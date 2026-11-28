"""SBP (Faster Payments System) QR: strict payload parser and a small HTTP client for the demo NSPK.

Contract: docs/SBP_QR.md. The QR link carries only qrcId/type/sum/CRC; merchant data comes from NSPK.
"""

import http.client
import json
import os
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal, Optional
from urllib.parse import quote

from pydantic import BaseModel, ConfigDict, ValidationError

DEFAULT_QR_HOST = "qr.nspk.demo"
DEFAULT_NSPK_URL = "http://localhost:8001"
DEFAULT_BANK_TOKEN = "demo-bank-token"
NSPK_TIMEOUT_S = 5.0
BANK_MEMBER_ID = "100000000004"  # this bank's SBP member id (demo), sent as payer_bank
MAX_PAYLOAD_LEN = 512
MAX_SUM_KOPECKS = 100_000_000  # 1 000 000 RUB, the NSPK limit

QrType = Literal["static", "dynamic"]

_TYPE_BY_CODE: dict[str, QrType] = {"01": "static", "02": "dynamic"}
_PREFIX_BY_TYPE: dict[QrType, str] = {"static": "AS", "dynamic": "AD"}
_LINK_RE = re.compile(r"https://([^/?#]+)/(A[SD][A-Z0-9]{30})\?(.+)", re.ASCII)
_CRC_RE = re.compile(r"[0-9A-F]{4}", re.ASCII)
_BANK_RE = re.compile(r"[0-9]{12}", re.ASCII)
_SUM_RE = re.compile(r"[1-9][0-9]{0,8}", re.ASCII)
QRC_ID_PATTERN = r"^A[SD][A-Z0-9]{30}$"

# NSPK 409 detail texts (shared contract strings); any other 409 = already paid.
_NSPK_EXPIRED_DETAIL = "Срок действия QR-кода истёк"
_NSPK_IDEMPOTENCY_DETAIL = "Конфликт идемпотентного ключа"


# ---------- errors (status_code + Russian message for the user) ----------

class QrError(Exception):
    status_code = 502
    message = "Сервис СБП недоступен"

    def __init__(self, message: Optional[str] = None) -> None:
        super().__init__(message or self.message)


class InvalidQr(QrError):
    status_code = 422
    message = "Это не QR-код СБП"


class QrNotFound(QrError):
    status_code = 404
    message = "QR-код не найден"


class QrAlreadyPaid(QrError):
    status_code = 409
    message = "QR-код уже оплачен"


class QrExpired(QrError):
    status_code = 409
    message = "Срок действия QR-кода истёк"


class QrAmountRejected(QrError):
    status_code = 422
    message = "Сумма не совпадает с суммой QR-кода"


class AmountRequired(QrError):
    status_code = 422
    message = "Укажите сумму платежа"


class NspkUnavailable(QrError):
    status_code = 502
    message = "Сервис СБП недоступен"


class NspkUncertain(NspkUnavailable):
    """POST /api/payments outcome unknown (network error/timeout, 5xx, malformed 2xx body).

    NSPK may or may not have accepted the payment; repeat the SAME request (same payer_ref).
    """
    message = "Сервис СБП недоступен, статус платежа уточняется"


# ---------- payload parser ----------

@dataclass(frozen=True)
class SbpQr:
    qrc_id: str
    type: QrType
    sum_kopecks: Optional[int]
    bank: str


def crc16(data: str) -> int:
    """CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, xorout 0."""
    crc = 0xFFFF
    for byte in data.encode("utf-8"):
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if crc & 0x8000 else (crc << 1)
            crc &= 0xFFFF
    return crc


def qr_host() -> str:
    return os.environ.get("NSPK_QR_HOST") or DEFAULT_QR_HOST


def parse_payload(payload: str) -> SbpQr:
    """Strictly validate an SBP QR link; raises InvalidQr on any deviation from the contract."""
    text = payload.strip()
    if not text or len(text) > MAX_PAYLOAD_LEN or not text.isascii():
        raise InvalidQr()

    body, sep, crc = text.rpartition("&crc=")
    if not sep or not _CRC_RE.fullmatch(crc) or f"{crc16(body):04X}" != crc:
        raise InvalidQr()

    match = _LINK_RE.fullmatch(body)
    if match is None:
        raise InvalidQr()
    host, qrc_id, query = match.groups()
    if host.lower() != qr_host().lower():
        raise InvalidQr()

    pairs = [item.partition("=") for item in query.split("&")]
    if any(not eq for _, eq, _ in pairs):
        raise InvalidQr()
    params = {key: value for key, _, value in pairs}
    keys = [key for key, _, _ in pairs]

    qr_type = _TYPE_BY_CODE.get(params.get("type", ""))
    if qr_type is None:
        raise InvalidQr()
    expected_keys = ["type", "bank", "sum", "cur"] if qr_type == "dynamic" else ["type", "bank", "cur"]
    if keys != expected_keys:  # exact set, order and no duplicates
        raise InvalidQr()
    if not qrc_id.startswith(_PREFIX_BY_TYPE[qr_type]):
        raise InvalidQr()
    if not _BANK_RE.fullmatch(params["bank"]) or params["cur"] != "RUB":
        raise InvalidQr()

    sum_kopecks: Optional[int] = None
    if qr_type == "dynamic":
        if not _SUM_RE.fullmatch(params["sum"]):
            raise InvalidQr()
        sum_kopecks = int(params["sum"])
        if sum_kopecks > MAX_SUM_KOPECKS:
            raise InvalidQr()

    return SbpQr(qrc_id=qrc_id, type=qr_type, sum_kopecks=sum_kopecks, bank=params["bank"])


def to_kopecks(amount: float) -> int:
    return int((Decimal(repr(float(amount))) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


# ---------- NSPK data (validated, since it comes from another service) ----------

class NspkMerchant(BaseModel):
    id: str
    name: str
    legal_name: str
    inn: str
    mcc: str
    city: str


class NspkQr(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    qrc_id: str
    type: QrType
    payload: str
    merchant: NspkMerchant
    amount: Optional[float]
    currency: Literal["RUB"]
    purpose: Optional[str]
    status: Literal["active", "paid", "expired"]
    created_at: str
    expires_at: Optional[str]


class NspkPayment(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    operation_id: str
    qrc_id: str
    amount: float
    status: Literal["accepted"]
    paid_at: str


def ensure_active(info: NspkQr) -> None:
    if info.status == "paid":
        raise QrAlreadyPaid()
    if info.status == "expired":
        raise QrExpired()


def ensure_matches(parsed: SbpQr, info: NspkQr) -> None:
    """The QR link must agree with what NSPK knows (id, type, fixed sum)."""
    if info.qrc_id != parsed.qrc_id or info.type != parsed.type:
        raise InvalidQr()
    if parsed.type == "dynamic":
        if info.amount is None or to_kopecks(info.amount) != parsed.sum_kopecks:
            raise InvalidQr()


# ---------- HTTP client ----------

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow redirects: the bank token must not be forwarded anywhere else."""

    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


def _decode_json(raw: bytes) -> Any:
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None


class NspkClient:
    """Calls the NSPK API and maps its responses to typed QrError exceptions.

    `_send` is the only network-touching method; tests override it to talk to an in-process app.
    """

    def __init__(self, base_url: str, token: str, timeout: float = NSPK_TIMEOUT_S) -> None:
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout = timeout

    @classmethod
    def from_env(cls) -> "NspkClient":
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
                return resp.status, _decode_json(resp.read(1_000_000))
        except urllib.error.HTTPError as exc:
            with exc:
                return exc.code, _decode_json(exc.read(1_000_000))
        except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as exc:  # refused, DNS, timeout, bad URL
            raise NspkUnavailable() from exc

    def get_qr(self, qrc_id: str) -> NspkQr:
        status, data = self._send("GET", f"/api/qr/{quote(qrc_id, safe='')}")
        if status == 404:
            raise QrNotFound()
        if status != 200:
            raise NspkUnavailable()
        try:
            return NspkQr.model_validate(data)
        except ValidationError as exc:
            raise NspkUnavailable() from exc

    def pay(self, qrc_id: str, amount: float, payer_ref: str) -> NspkPayment:
        """One payment attempt. `payer_ref` is the idempotency key: a repeat with the same key returns
        the original operation. Raises NspkUncertain when the outcome is unknown (safe to retry with
        the same key); every other QrError is a definite rejection (nothing was paid).
        """
        body = {"qrc_id": qrc_id, "amount": amount, "payer_bank": BANK_MEMBER_ID, "payer_ref": payer_ref}
        try:
            status, data = self._send("POST", "/api/payments", body, headers={"X-Bank-Token": self.token})
        except NspkUnavailable as exc:  # the request may have reached NSPK
            raise NspkUncertain() from exc
        if status == 404:
            raise QrNotFound()
        if status == 409:
            detail = data.get("detail") if isinstance(data, dict) else None
            if detail == _NSPK_EXPIRED_DETAIL:
                raise QrExpired()
            if detail == _NSPK_IDEMPOTENCY_DETAIL:
                raise NspkUnavailable()
            raise QrAlreadyPaid()
        if status == 422:
            raise QrAmountRejected()
        if status >= 500:
            raise NspkUncertain()
        if status != 201:  # 401 = token misconfiguration, other 4xx: rejected, nothing paid
            raise NspkUnavailable()
        try:
            payment = NspkPayment.model_validate(data)
        except ValidationError as exc:
            raise NspkUncertain() from exc
        if payment.qrc_id != qrc_id or to_kopecks(payment.amount) != to_kopecks(amount):
            raise NspkUncertain()
        return payment


def get_nspk_client() -> NspkClient:
    """FastAPI dependency; tests replace it via app.dependency_overrides."""
    return NspkClient.from_env()
