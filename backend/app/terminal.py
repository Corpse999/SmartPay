"""HTTP client for the demo NSPK payment terminals ("payment by Bluetooth", docs/BLE_PAY.md).

Bluetooth is simulated: "scanning for a terminal nearby" is a poll of NSPK `GET /api/nearby`.
Everything NSPK returns is validated, since it comes from another service.
"""

import http.client
import json
import logging
import os
import re
import urllib.error
import urllib.request
from typing import Annotated, Any, Literal, Optional
from urllib.parse import quote

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from app.money import money

logger = logging.getLogger(__name__)

DEFAULT_NSPK_URL = "http://localhost:8001"
DEFAULT_BANK_TOKEN = "demo-bank-token"
NSPK_TIMEOUT_S = 5.0
BANK_MEMBER_ID = "100000000004"  # this bank's SBP member id (demo), sent as payer_bank
MAX_RESPONSE_BYTES = 1_000_000
MAX_NEARBY = 10  # NSPK returns at most 10; also bounds the ranking work per poll

INVOICE_ID_PATTERN = r"^B[A-Z0-9]{31}$"
OPERATION_ID_PATTERN = r"^A[A-Z0-9]{31}$"
_INVOICE_ID_RE = re.compile(INVOICE_ID_PATTERN, re.ASCII)

# NSPK 409 detail texts for POST /api/payments (shared contract strings); any other 409 = already paid.
_NSPK_EXPIRED_DETAIL = "Срок действия счёта истёк"
_NSPK_CANCELLED_DETAIL = "Счёт отменён"
_NSPK_IDEMPOTENCY_DETAIL = "Конфликт идемпотентного ключа"


# ---------- errors (status_code + Russian message for the user) ----------

class TerminalError(Exception):
    status_code = 502
    message = "Платёжный терминал недоступен"

    def __init__(self, message: Optional[str] = None) -> None:
        super().__init__(message or self.message)


class InvoiceNotFound(TerminalError):
    status_code = 404
    message = "Счёт не найден"


class InvoiceAlreadyPaid(TerminalError):
    status_code = 409
    message = "Счёт уже оплачен"


class InvoiceCancelled(TerminalError):
    status_code = 409
    message = "Счёт отменён"


class InvoiceExpired(TerminalError):
    status_code = 409
    message = "Срок действия счёта истёк"


class AmountRejected(TerminalError):
    status_code = 422
    message = "Сумма не совпадает с суммой счёта"


class TerminalUnavailable(TerminalError):
    """NSPK unreachable, misconfigured (e.g. wrong token) or returned an invalid response."""


class TerminalUncertain(TerminalUnavailable):
    """POST /api/payments outcome unknown (network error/timeout, 5xx, malformed or inconsistent 2xx).

    NSPK may or may not have accepted the payment; repeat the SAME request (same payer_ref).
    """
    message = "Платёжный терминал недоступен, статус платежа уточняется"


# ---------- NSPK data ----------

NspkAmount = Annotated[float, Field(ge=0.01, le=1_000_000)]
InvoiceId = Annotated[str, StringConstraints(pattern=INVOICE_ID_PATTERN)]
InvoiceStatus = Literal["waiting", "paid", "cancelled", "expired"]


class _NspkModel(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)


class NspkMerchant(_NspkModel):
    id: str
    name: str
    legal_name: str
    inn: str
    mcc: str
    city: str
    address: str
    terminal_id: str


class NspkInvoicePayment(_NspkModel):
    operation_id: str
    amount: float
    payer_bank: str
    paid_at: str


class NspkInvoice(_NspkModel):
    invoice_id: InvoiceId
    merchant: NspkMerchant
    amount: NspkAmount
    currency: Literal["RUB"]
    purpose: Optional[str]
    order_number: str
    status: InvoiceStatus
    created_at: str
    expires_at: str
    payment: Optional[NspkInvoicePayment] = None


class NspkPayment(_NspkModel):
    operation_id: Annotated[str, StringConstraints(pattern=OPERATION_ID_PATTERN)]
    invoice_id: str
    amount: float
    status: Literal["accepted"]
    paid_at: str


def ensure_waiting(invoice: NspkInvoice) -> None:
    """Only a `waiting` invoice can be paid; map the other statuses to their user errors."""
    if invoice.status == "paid":
        raise InvoiceAlreadyPaid()
    if invoice.status == "cancelled":
        raise InvoiceCancelled()
    if invoice.status == "expired":
        raise InvoiceExpired()


# ---------- HTTP client ----------

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow redirects: the bank token must not be forwarded anywhere else."""

    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


# No ProxyHandler entries: environment proxies are ignored, so the token goes only to NSPK_URL.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


def _decode_json(raw: bytes) -> Any:
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None


class TerminalClient:
    """Calls the NSPK API and maps its responses to typed TerminalError exceptions.

    `_send` is the only network-touching method; tests override it to talk to an in-process app.
    """

    def __init__(self, base_url: str, token: str, timeout: float = NSPK_TIMEOUT_S) -> None:
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout = timeout

    @classmethod
    def from_env(cls) -> "TerminalClient":
        return cls(
            base_url=os.environ.get("NSPK_URL") or DEFAULT_NSPK_URL,
            token=os.environ.get("NSPK_BANK_TOKEN") or DEFAULT_BANK_TOKEN,
        )

    def _send(self, method: str, path: str, body: Optional[dict] = None,
              headers: Optional[dict[str, str]] = None) -> tuple[int, Any]:
        data = None if body is None else json.dumps(body).encode("utf-8")
        all_headers = {"Accept": "application/json", **(headers or {})}
        if data is not None:
            all_headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.base_url + path, data=data, method=method, headers=all_headers)
        try:
            with _OPENER.open(req, timeout=self.timeout) as resp:
                return resp.status, _decode_json(resp.read(MAX_RESPONSE_BYTES))
        except urllib.error.HTTPError as exc:  # non-2xx (redirects too, since they are not followed)
            with exc:
                return exc.code, _decode_json(exc.read(MAX_RESPONSE_BYTES))
        except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as exc:  # refused, DNS, timeout, bad URL
            raise TerminalUnavailable() from exc

    def _auth(self) -> dict[str, str]:
        return {"X-Bank-Token": self.token}

    def list_nearby(self) -> list[NspkInvoice]:
        """"BLE scan": waiting invoices of terminals nearby, newest first (as NSPK orders them).

        The response must be a JSON list, otherwise TerminalUnavailable. Individual items that fail
        validation or are not `waiting` are DROPPED (and logged) rather than failing the whole scan:
        one bad terminal must not hide the others, and a dropped invoice simply is not offered for
        payment (paying re-fetches and re-validates the invoice anyway). Duplicates are dropped too;
        at most MAX_NEARBY items are returned.
        """
        status, data = self._send("GET", "/api/nearby", headers=self._auth())
        if status != 200 or not isinstance(data, list):
            raise TerminalUnavailable()
        result: list[NspkInvoice] = []
        seen: set[str] = set()
        for item in data:
            try:
                invoice = NspkInvoice.model_validate(item)
            except ValidationError:
                logger.warning("NSPK /api/nearby: dropped malformed invoice")
                continue
            if invoice.status != "waiting" or invoice.invoice_id in seen:
                continue
            seen.add(invoice.invoice_id)
            result.append(invoice)
            if len(result) == MAX_NEARBY:
                break
        return result

    def get_invoice(self, invoice_id: str) -> NspkInvoice:
        if not _INVOICE_ID_RE.fullmatch(invoice_id):
            raise InvoiceNotFound()
        status, data = self._send("GET", f"/api/invoices/{quote(invoice_id, safe='')}")
        if status == 404:
            raise InvoiceNotFound()
        if status != 200:
            raise TerminalUnavailable()
        try:
            invoice = NspkInvoice.model_validate(data)
        except ValidationError as exc:
            raise TerminalUnavailable() from exc
        if invoice.invoice_id != invoice_id:
            raise TerminalUnavailable()
        return invoice

    def pay(self, invoice_id: str, amount: float, payer_ref: str) -> NspkPayment:
        """One payment attempt. `payer_ref` is the idempotency key: a repeat with the same key returns
        the original operation. Raises TerminalUncertain when the outcome is unknown (safe to retry
        with the same key); every other TerminalError is a definite rejection (nothing was paid).
        """
        body = {"invoice_id": invoice_id, "amount": amount, "payer_bank": BANK_MEMBER_ID,
                "payer_ref": payer_ref}
        try:
            status, data = self._send("POST", "/api/payments", body, headers=self._auth())
        except TerminalUnavailable as exc:  # the request may have reached NSPK
            raise TerminalUncertain() from exc
        if status == 404:
            raise InvoiceNotFound()
        if status == 409:
            detail = data.get("detail") if isinstance(data, dict) else None
            if detail == _NSPK_EXPIRED_DETAIL:
                raise InvoiceExpired()
            if detail == _NSPK_CANCELLED_DETAIL:
                raise InvoiceCancelled()
            if detail == _NSPK_IDEMPOTENCY_DETAIL:
                raise TerminalUnavailable()
            raise InvoiceAlreadyPaid()
        if status == 422:
            detail = data.get("detail") if isinstance(data, dict) else None
            if detail == AmountRejected.message:
                raise AmountRejected()
            raise TerminalUnavailable()  # request validation error at NSPK: rejected, nothing paid
        if status >= 500:
            raise TerminalUncertain()
        if not 200 <= status < 300:  # 401 = token misconfiguration, other 3xx/4xx: rejected, nothing paid
            raise TerminalUnavailable()
        try:  # 201 per contract; any 2xx means NSPK processed it, so an unusable body is "unknown"
            payment = NspkPayment.model_validate(data)
        except ValidationError as exc:
            raise TerminalUncertain() from exc
        if payment.invoice_id != invoice_id or money(payment.amount) != money(amount):
            raise TerminalUncertain()
        return payment


def get_terminal_client() -> TerminalClient:
    """FastAPI dependency; tests replace it via app.dependency_overrides."""
    return TerminalClient.from_env()
