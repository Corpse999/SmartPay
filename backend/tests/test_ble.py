"""Payment by Bluetooth (demo): NSPK terminal client, /api/ble router, end-to-end with the real NSPK."""

import http.server
import math
import re
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Optional

import pytest
from fastapi.testclient import TestClient

from app import db
from app.mcc import category_for_mcc
from app.terminal import (
    BANK_MEMBER_ID, AmountRejected, InvoiceAlreadyPaid, InvoiceCancelled, InvoiceExpired, InvoiceNotFound,
    NspkInvoice, NspkPayment, TerminalClient, TerminalUnavailable, TerminalUncertain, get_terminal_client,
)
from tests.conftest import card_payload

INV_ID = "B" + "1" * 31
INV_ID2 = "B" + "2" * 31
OP_ID = "A" + "Z" * 31


def merchant(name: str = "Пятёрочка", mcc: str = "5411") -> dict:
    return {"id": "m-x", "name": name, "legal_name": f"ООО «{name}» (демо)", "inn": "7700000001",
            "mcc": mcc, "city": "Москва", "address": "ул. Тверская, 12", "terminal_id": "10000001"}


def invoice_data(invoice_id: str = INV_ID, amount: Any = 1500.0, status: str = "waiting",
                 name: str = "Пятёрочка", mcc: str = "5411", purpose: Optional[str] = None) -> dict:
    return {"invoice_id": invoice_id, "merchant": merchant(name, mcc), "amount": amount, "currency": "RUB",
            "purpose": purpose, "order_number": "000042", "status": status,
            "created_at": "2026-11-30T12:00:00+00:00", "expires_at": "2026-11-30T12:05:00+00:00",
            "payment": None}


def payment_data(invoice_id: str = INV_ID, amount: Any = 1.0, operation_id: str = OP_ID) -> dict:
    return {"operation_id": operation_id, "invoice_id": invoice_id, "amount": amount, "status": "accepted",
            "paid_at": "2026-11-30T12:01:00+00:00"}


# ---------- MCC ----------

@pytest.mark.parametrize("mcc, category", [
    ("5411", "groceries"), ("5499", "groceries"), ("5812", "restaurants"), ("5814", "cafe"),
    ("4121", "taxi"), ("4111", "transport"), ("5541", "fuel"), ("5983", "fuel"), ("5912", "pharmacy"),
    ("5651", "clothing"), ("5732", "electronics"), ("5399", "marketplace"), ("4511", "travel"),
    ("3000", "travel"), ("3350", "travel"), ("3351", "other"), ("3500", "other"), ("3501", "travel"),
    ("3999", "travel"), ("7011", "travel"), ("5815", "entertainment"), ("7999", "entertainment"),
    ("5977", "beauty"), ("4814", "utilities"), ("4900", "utilities"), ("1234", "other"),
    ("", "other"), ("54111", "other"), ("54a1", "other"), ("٥٤١١", "other"),
])
def test_mcc_mapping(mcc, category):
    assert category_for_mcc(mcc) == category


# ---------- TerminalClient response mapping (no network) ----------

class ScriptedClient(TerminalClient):
    """Real client logic; `_send` returns a scripted response (or raises) and records requests."""

    def __init__(self, status: int = 200, data: Any = None, exc: Optional[Exception] = None) -> None:
        super().__init__("http://nspk.invalid", "secret-token")
        self.status, self.data, self.exc = status, data, exc
        self.requests: list[tuple] = []

    def _send(self, method, path, body=None, headers=None):
        self.requests.append((method, path, body, headers))
        if self.exc:
            raise self.exc
        return self.status, self.data


@pytest.mark.parametrize("status, data, expected", [
    (404, {"detail": "Счёт не найден"}, InvoiceNotFound),
    (409, {"detail": "Срок действия счёта истёк"}, InvoiceExpired),
    (409, {"detail": "Счёт отменён"}, InvoiceCancelled),
    (409, {"detail": "Счёт уже оплачен"}, InvoiceAlreadyPaid),
    (409, None, InvoiceAlreadyPaid),
    (409, {"detail": "Конфликт идемпотентного ключа"}, TerminalUnavailable),
    (422, {"detail": "Сумма не совпадает с суммой счёта"}, AmountRejected),
    (422, {"detail": [{"loc": ["body", "payer_bank"], "msg": "bad"}]}, TerminalUnavailable),
    (401, {"detail": "Неверный токен банка"}, TerminalUnavailable),
    (400, None, TerminalUnavailable),
    (302, None, TerminalUnavailable),
    (500, None, TerminalUncertain),
    (503, {"detail": "x"}, TerminalUncertain),
    (201, None, TerminalUncertain),
    (201, {"unexpected": True}, TerminalUncertain),
    (201, payment_data(amount=math.nan), TerminalUncertain),
    (201, payment_data(amount=2.0), TerminalUncertain),            # amount differs from the request
    (201, payment_data(invoice_id=INV_ID2), TerminalUncertain),    # another invoice
    (201, payment_data(operation_id="bad"), TerminalUncertain),
    (201, {**payment_data(), "status": "rejected"}, TerminalUncertain),
])
def test_client_pay_mapping(status, data, expected):
    with pytest.raises(expected) as info:
        ScriptedClient(status, data).pay(INV_ID, 1.0, payer_ref="r")
    # only an unknown outcome may be retried; definite rejections must not be TerminalUncertain
    assert isinstance(info.value, TerminalUncertain) == (expected is TerminalUncertain)
    assert info.value.status_code == expected.status_code


def test_client_pay_success_and_request():
    client = ScriptedClient(201, payment_data(amount=1500))
    payment = client.pay(INV_ID, 1500.0, payer_ref="ref-1")
    assert payment.operation_id == OP_ID and payment.amount == 1500
    method, path, body, headers = client.requests[0]
    assert (method, path) == ("POST", "/api/payments")
    assert body == {"invoice_id": INV_ID, "amount": 1500.0, "payer_bank": BANK_MEMBER_ID, "payer_ref": "ref-1"}
    assert headers == {"X-Bank-Token": "secret-token"}


def test_client_pay_network_error_is_uncertain():
    with pytest.raises(TerminalUncertain):
        ScriptedClient(exc=TerminalUnavailable()).pay(INV_ID, 1.0, payer_ref="r")


def test_client_get_invoice():
    client = ScriptedClient(200, invoice_data(purpose="Заказ 7"))
    invoice = client.get_invoice(INV_ID)
    assert invoice.amount == 1500 and invoice.purpose == "Заказ 7" and invoice.merchant.terminal_id == "10000001"
    method, path, _, headers = client.requests[0]
    assert (method, path) == ("GET", f"/api/invoices/{INV_ID}")
    assert not headers or "X-Bank-Token" not in headers  # public endpoint: the token is not sent


@pytest.mark.parametrize("status, data, expected", [
    (404, {"detail": "Счёт не найден"}, InvoiceNotFound),
    (500, None, TerminalUnavailable),
    (401, None, TerminalUnavailable),
    (200, None, TerminalUnavailable),
    (200, {"bad": 1}, TerminalUnavailable),
    (200, invoice_data(amount=math.inf), TerminalUnavailable),
    (200, invoice_data(amount=0), TerminalUnavailable),
    (200, invoice_data(amount=-5), TerminalUnavailable),
    (200, invoice_data(status="unknown"), TerminalUnavailable),
    (200, invoice_data(invoice_id=INV_ID2), TerminalUnavailable),  # NSPK answered about another invoice
])
def test_client_get_invoice_errors(status, data, expected):
    with pytest.raises(expected):
        ScriptedClient(status, data).get_invoice(INV_ID)


def test_client_get_invoice_rejects_bad_id_without_request():
    client = ScriptedClient(200, invoice_data())
    with pytest.raises(InvoiceNotFound):
        client.get_invoice("../api/nearby")
    assert client.requests == []


def test_client_list_nearby_drops_bad_items():
    data = [
        invoice_data(INV_ID),
        {"invoice_id": "garbage"},
        invoice_data("B" + "3" * 31, amount=math.nan),
        invoice_data("B" + "4" * 31, status="paid"),
        "not an object",
        invoice_data(INV_ID),  # duplicate
        invoice_data(INV_ID2, name="Лукойл", mcc="5541"),
    ]
    client = ScriptedClient(200, data)
    items = client.list_nearby()
    assert [i.invoice_id for i in items] == [INV_ID, INV_ID2]
    method, path, _, headers = client.requests[0]
    assert (method, path, headers) == ("GET", "/api/nearby", {"X-Bank-Token": "secret-token"})


def test_client_list_nearby_limit():
    data = [invoice_data("B" + f"{i:031d}") for i in range(15)]
    assert len(ScriptedClient(200, data).list_nearby()) == 10


@pytest.mark.parametrize("status, data, exc", [
    (200, {"items": []}, None),
    (200, None, None),
    (401, {"detail": "Неверный токен банка"}, None),
    (500, None, None),
    (0, None, TerminalUnavailable()),
])
def test_client_list_nearby_errors(status, data, exc):
    with pytest.raises(TerminalUnavailable):
        ScriptedClient(status, data, exc).list_nearby()


def test_client_network_error_is_unavailable():
    # Port 9 on localhost is (practically) never listening: connection refused -> TerminalUnavailable.
    with pytest.raises(TerminalUnavailable):
        TerminalClient("http://127.0.0.1:9", "t", timeout=2).get_invoice(INV_ID)


class _Recorder(http.server.BaseHTTPRequestHandler):
    """/api/nearby answers with a redirect to /stolen on the same server; every request is recorded."""

    seen: list[tuple[str, Optional[str]]] = []

    def do_GET(self):  # noqa: N802 (http.server API)
        self.seen.append((self.path, self.headers.get("X-Bank-Token")))
        if self.path == "/api/nearby":
            self.send_response(302)
            self.send_header("Location", "/stolen")
            self.send_header("Content-Length", "0")
            self.end_headers()
        else:
            body = b"[]"
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    def log_message(self, *args):
        pass


@pytest.fixture()
def recorder_url():
    _Recorder.seen = []
    server = http.server.HTTPServer(("127.0.0.1", 0), _Recorder)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()


def test_client_does_not_follow_redirects_nor_use_env_proxy(recorder_url, monkeypatch):
    # An env proxy pointing nowhere must be ignored (the token may only go to NSPK_URL).
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:9")
    monkeypatch.setenv("http_proxy", "http://127.0.0.1:9")
    monkeypatch.delenv("NO_PROXY", raising=False)
    monkeypatch.delenv("no_proxy", raising=False)
    client = TerminalClient(recorder_url, "secret-token", timeout=5)
    with pytest.raises(TerminalUnavailable):
        client.list_nearby()
    assert _Recorder.seen == [("/api/nearby", "secret-token")]  # reached directly, redirect not followed


def test_get_terminal_client_from_env(monkeypatch):
    monkeypatch.setenv("NSPK_URL", "http://nspk.example:9000/")
    monkeypatch.setenv("NSPK_BANK_TOKEN", "tok")
    client = get_terminal_client()
    assert (client.base_url, client.token) == ("http://nspk.example:9000", "tok")
    monkeypatch.delenv("NSPK_URL")
    monkeypatch.delenv("NSPK_BANK_TOKEN")
    client = get_terminal_client()
    assert (client.base_url, client.token) == ("http://localhost:8001", "demo-bank-token")


# ---------- fake terminal for router tests ----------

class FakeTerminal:
    """Duck-typed stand-in for TerminalClient; `pay` is idempotent by payer_ref like the real NSPK."""

    def __init__(self) -> None:
        self.invoices: dict[str, NspkInvoice] = {}
        self.payments: list[dict] = []          # payments NSPK actually accepted
        self.calls: list[dict] = []             # every pay() request
        self.pay_error: Optional[Exception] = None
        self.lose_responses = 0                 # accept the payment, then "lose" the response N times
        self.down = False
        self.check_unlocked = False             # get_invoice asserts the bank DB write lock is free
        self._by_ref: dict[str, NspkPayment] = {}

    def add(self, invoice_id: str = INV_ID, amount: float = 1500.0, **kwargs: Any) -> None:
        self.invoices[invoice_id] = NspkInvoice.model_validate(invoice_data(invoice_id, amount, **kwargs))

    def list_nearby(self) -> list[NspkInvoice]:
        if self.down:
            raise TerminalUnavailable()
        return [i for i in reversed(self.invoices.values()) if i.status == "waiting"]

    def get_invoice(self, invoice_id: str) -> NspkInvoice:
        if self.check_unlocked:
            probe = sqlite3.connect(db.db_path(), timeout=0)
            try:
                probe.execute("BEGIN IMMEDIATE")  # raises "database is locked" if the bank holds the lock
                probe.execute("ROLLBACK")
            finally:
                probe.close()
        if self.down:
            raise TerminalUnavailable()
        if invoice_id not in self.invoices:
            raise InvoiceNotFound()
        return self.invoices[invoice_id]

    def pay(self, invoice_id: str, amount: float, payer_ref: str) -> NspkPayment:
        self.calls.append({"invoice_id": invoice_id, "amount": amount, "payer_ref": payer_ref})
        if self.pay_error is not None:
            raise self.pay_error
        op = self._by_ref.get(payer_ref)
        if op is None:
            op_id = OP_ID if not self.payments else "A" + f"{len(self.payments):031d}"
            op = NspkPayment.model_validate(payment_data(invoice_id, amount, op_id))
            self._by_ref[payer_ref] = op
            self.payments.append({"invoice_id": invoice_id, "amount": amount, "payer_ref": payer_ref})
        if self.lose_responses > 0:
            self.lose_responses -= 1
            raise TerminalUncertain()
        return op


@pytest.fixture(autouse=True)
def no_retry_pause(monkeypatch):
    from app.routers import ble

    monkeypatch.setattr(ble, "PAY_RETRY_BACKOFF_S", (0, 0))


@pytest.fixture()
def terminal(client):
    from app.main import app

    fake = FakeTerminal()
    app.dependency_overrides[get_terminal_client] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_terminal_client, None)


def tx_count(client) -> int:
    return len(client.get("/api/transactions", params={"limit": 200}).json())


# ---------- GET /api/ble/nearby ----------

def test_nearby_lists_invoices_with_recommendation(client, terminal):
    terminal.add(INV_ID, 1500.0, purpose="Заказ 7")
    terminal.add(INV_ID2, 1000.0, name="Лукойл", mcc="5541")
    terminal.add("B" + "5" * 31, 10.0, status="cancelled")
    r = client.get("/api/ble/nearby")
    assert r.status_code == 200, r.text
    body = r.json()
    assert [i["invoice_id"] for i in body] == [INV_ID2, INV_ID]
    fuel, groceries = body
    assert fuel["category"] == "fuel" and fuel["amount"] == 1000
    assert fuel["recommendation"]["best"]["card"]["name"] == "Мир Выгода"
    assert groceries["category"] == "groceries" and groceries["purpose"] == "Заказ 7"
    assert groceries["merchant"] == {k: v for k, v in merchant().items() if k != "id"}
    assert groceries["order_number"] == "000042"
    assert groceries["created_at"] == "2026-11-30T12:00:00+00:00"
    assert groceries["expires_at"] == "2026-11-30T12:05:00+00:00"
    rec = groceries["recommendation"]
    assert rec["category"] == "groceries" and rec["amount"] == 1500
    assert rec["best"]["card"]["name"] == "Кэшбэк Плюс" and len(rec["options"]) >= 2
    assert terminal.payments == []


def test_nearby_empty(client, terminal):
    r = client.get("/api/ble/nearby")
    assert r.status_code == 200 and r.json() == []


def test_nearby_no_active_cards(empty_client, terminal):
    terminal.add()
    body = empty_client.get("/api/ble/nearby").json()
    assert body[0]["recommendation"]["best"] is None and body[0]["recommendation"]["options"] == []


def test_nearby_terminal_down(client, terminal):
    terminal.down = True
    r = client.get("/api/ble/nearby")
    assert r.status_code == 502 and r.json()["detail"] == "Платёжный терминал недоступен"


# ---------- POST /api/ble/pay ----------

def test_pay_best_card_by_mcc(client, terminal):
    terminal.add(INV_ID, 1000.0, name="Лукойл", mcc="5541")
    before = tx_count(client)
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID, "amount": 1})  # client amount is ignored
    assert r.status_code == 201, r.text
    tx = r.json()["transaction"]
    assert tx["card_name"] == "Мир Выгода" and tx["category"] == "fuel" and tx["merchant"] == "Лукойл"
    assert tx["amount"] == 1000 and tx["reward"] == 50 and tx["was_optimal"] is True
    assert tx["channel"] == "ble" and tx["mcc"] == "5541" and tx["operation_id"] == OP_ID
    assert r.json()["recommendation"]["best"]["card"]["name"] == "Мир Выгода"
    assert len(terminal.payments) == 1 and terminal.calls == terminal.payments
    assert terminal.payments[0]["invoice_id"] == INV_ID and terminal.payments[0]["amount"] == 1000.0
    assert re.fullmatch(r"[0-9a-f]{32}", terminal.payments[0]["payer_ref"])
    assert tx_count(client) == before + 1
    assert client.get("/api/transactions").json()[0] == tx


def test_pay_explicit_card(client, terminal):
    terminal.add(INV_ID, 200.0)
    card = next(c for c in client.get("/api/cards").json() if c["name"] == "Гурман")
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID, "card_id": card["id"]})
    assert r.status_code == 201
    tx = r.json()["transaction"]
    assert tx["card_id"] == card["id"] and tx["was_optimal"] is False


@pytest.mark.parametrize("status, message", [
    ("paid", "Счёт уже оплачен"),
    ("cancelled", "Счёт отменён"),
    ("expired", "Срок действия счёта истёк"),
])
def test_pay_status_checked_before_paying(client, terminal, status, message):
    terminal.add(INV_ID, 500.0, status=status)
    before = tx_count(client)
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID})
    assert r.status_code == 409 and r.json()["detail"] == message
    assert terminal.calls == [] and tx_count(client) == before


def test_pay_not_found_and_terminal_down(client, terminal):
    before = tx_count(client)
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID})
    assert r.status_code == 404 and r.json()["detail"] == "Счёт не найден"
    terminal.add(INV_ID, 500.0)
    terminal.down = True
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID})
    assert r.status_code == 502 and r.json()["detail"] == "Платёжный терминал недоступен"
    assert terminal.calls == [] and tx_count(client) == before


@pytest.mark.parametrize("body", [
    {},
    {"invoice_id": "bad"},
    {"invoice_id": "b" + "1" * 31},
    {"invoice_id": "A" + "1" * 31},
    {"invoice_id": INV_ID + "1"},
    {"invoice_id": INV_ID, "card_id": "x"},
])
def test_pay_validation(client, terminal, body):
    terminal.add(INV_ID, 500.0)
    assert client.post("/api/ble/pay", json=body).status_code == 422
    assert terminal.calls == []


def test_pay_card_errors(client, terminal):
    terminal.add(INV_ID, 500.0)
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID, "card_id": 9999})
    assert r.status_code == 404 and r.json()["detail"] == "Карта не найдена"
    card = client.post("/api/cards", json=card_payload(is_active=False)).json()
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID, "card_id": card["id"]})
    assert r.status_code == 422 and r.json()["detail"] == "Карта неактивна"
    assert terminal.calls == []


def test_pay_no_active_cards(empty_client, terminal):
    terminal.add(INV_ID, 500.0)
    r = empty_client.post("/api/ble/pay", json={"invoice_id": INV_ID})
    assert r.status_code == 409 and r.json()["detail"] == "Нет активных карт"
    assert terminal.calls == []


@pytest.mark.parametrize("error, code, message", [
    (InvoiceAlreadyPaid(), 409, "Счёт уже оплачен"),
    (InvoiceCancelled(), 409, "Счёт отменён"),
    (InvoiceExpired(), 409, "Срок действия счёта истёк"),
    (InvoiceNotFound(), 404, "Счёт не найден"),
    (AmountRejected(), 422, "Сумма не совпадает с суммой счёта"),
    (TerminalUnavailable(), 502, "Платёжный терминал недоступен"),  # definite rejection, not retried
    (TerminalUncertain(), 502, "Платёжный терминал недоступен, статус платежа уточняется"),
])
def test_pay_terminal_failure_rolls_back(client, terminal, error, code, message):
    terminal.add(INV_ID, 500.0)
    terminal.pay_error = error
    before = tx_count(client)
    stats_before = client.get("/api/stats").json()
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID})
    assert r.status_code == code and r.json()["detail"] == message
    assert tx_count(client) == before
    assert client.get("/api/stats").json() == stats_before
    assert len({c["payer_ref"] for c in terminal.calls}) == 1  # retries reuse the same idempotency key
    assert len(terminal.calls) == (3 if isinstance(error, TerminalUncertain) else 1)


def test_pay_uncertain_logs_payer_ref(client, terminal, caplog):
    terminal.add(INV_ID, 500.0)
    terminal.pay_error = TerminalUncertain()
    with caplog.at_level("WARNING", logger="app.routers.ble"):
        assert client.post("/api/ble/pay", json={"invoice_id": INV_ID}).status_code == 502
    assert terminal.calls[0]["payer_ref"] in caplog.text and INV_ID in caplog.text


def test_pay_lost_response_is_retried_idempotently(client, terminal):
    terminal.add(INV_ID, 500.0)
    terminal.lose_responses = 1
    before = tx_count(client)
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID})
    assert r.status_code == 201, r.text
    assert r.json()["transaction"]["operation_id"] == OP_ID
    assert len(terminal.calls) == 2 and terminal.calls[0] == terminal.calls[1]  # same body, same payer_ref
    assert len(terminal.payments) == 1
    assert tx_count(client) == before + 1


def test_pay_each_request_has_new_payer_ref(client, terminal):
    terminal.add(INV_ID, 10.0)
    terminal.add(INV_ID2, 20.0)
    for invoice_id in (INV_ID, INV_ID2):
        assert client.post("/api/ble/pay", json={"invoice_id": invoice_id}).status_code == 201
    assert len({p["payer_ref"] for p in terminal.payments}) == 2


def test_pay_fetches_invoice_outside_db_lock(client, terminal):
    terminal.add(INV_ID, 500.0)
    terminal.check_unlocked = True
    assert client.post("/api/ble/pay", json={"invoice_id": INV_ID}).status_code == 201


def test_pay_db_locked_503(client, terminal, monkeypatch):
    from app.routers import ble

    @contextmanager
    def locked(_conn):
        raise sqlite3.OperationalError("database is locked")
        yield  # pragma: no cover

    terminal.add(INV_ID, 500.0)
    monkeypatch.setattr(ble.db, "write_tx", locked)
    r = client.post("/api/ble/pay", json={"invoice_id": INV_ID})
    assert r.status_code == 503 and r.json()["detail"] == "Сервис временно занят, повторите попытку"
    assert terminal.calls == []


def test_manual_payment_channel(client):
    r = client.post("/api/payments", json={"amount": 100, "category": "other", "merchant": "X"})
    tx = r.json()["transaction"]
    assert tx["channel"] == "manual" and tx["mcc"] is None and tx["operation_id"] is None


def test_legacy_sbp_qr_rows_still_readable(client):
    conn = db.connect()
    try:
        with db.write_tx(conn):
            conn.execute("UPDATE transactions SET channel = 'sbp_qr', operation_id = ? WHERE id = "
                         "(SELECT MIN(id) FROM transactions)", (OP_ID,))
    finally:
        conn.close()
    r = client.get("/api/transactions", params={"limit": 200})
    assert r.status_code == 200
    assert any(t["channel"] == "sbp_qr" and t["operation_id"] == OP_ID for t in r.json())


# ---------- migration ----------

OLD_SCHEMA = """
CREATE TABLE cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, bank TEXT NOT NULL, last4 TEXT NOT NULL,
    payment_system TEXT NOT NULL, color TEXT NOT NULL, reward_type TEXT NOT NULL, point_value REAL NOT NULL,
    base_rate REAL NOT NULL, category_rates TEXT NOT NULL, monthly_cap REAL, is_active INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER REFERENCES cards(id) ON DELETE SET NULL,
    card_name TEXT NOT NULL, card_last4 TEXT NOT NULL, merchant TEXT NOT NULL, category TEXT NOT NULL,
    amount REAL NOT NULL, reward REAL NOT NULL, best_reward REAL NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO meta VALUES ('seeded', 'old');
INSERT INTO transactions (card_id, card_name, card_last4, merchant, category, amount, reward,
    best_reward, created_at) VALUES (NULL, 'Old', '0000', 'Старый магазин', 'other', 10, 0.1, 0.1,
    '2026-01-01T00:00:00+00:00');
"""


def test_migration_of_old_db(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    raw = sqlite3.connect(path)
    raw.executescript(OLD_SCHEMA)
    raw.close()
    monkeypatch.setenv("DB_PATH", str(path))
    from app.main import app

    with TestClient(app) as c:
        txs = c.get("/api/transactions").json()
        assert len(txs) == 1
        assert txs[0]["merchant"] == "Старый магазин"
        assert (txs[0]["channel"], txs[0]["mcc"], txs[0]["operation_id"]) == ("manual", None, None)
        assert c.get("/api/cards").json() == []  # not re-seeded
    with TestClient(app) as c:  # second start: migration is idempotent
        assert len(c.get("/api/transactions").json()) == 1

    conn = db.connect()
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(transactions)").fetchall()}
    conn.close()
    assert {"channel", "mcc", "operation_id"} <= cols


# ---------- end-to-end: bank + in-process NSPK ----------

NSPK_DIR = Path(__file__).resolve().parents[2] / "nspk"


@pytest.fixture()
def nspk_app(tmp_path, monkeypatch):
    if not (NSPK_DIR / "nspk_app").is_dir():
        pytest.skip("nspk service not found next to backend/")
    monkeypatch.syspath_prepend(str(NSPK_DIR))
    monkeypatch.setenv("NSPK_DB_PATH", str(tmp_path / "nspk.db"))
    monkeypatch.delenv("NSPK_BANK_TOKEN", raising=False)
    from nspk_app.main import app

    with TestClient(app) as c:
        yield c


class InProcessTerminal(TerminalClient):
    """Real TerminalClient (including all response mapping); only the transport goes to a TestClient."""

    def __init__(self, tc: TestClient, token: str = "demo-bank-token") -> None:
        super().__init__("http://nspk.local", token)
        self.tc = tc

    def _send(self, method, path, body=None, headers=None):
        r = self.tc.request(method, path, json=body, headers=headers or {})
        try:
            return r.status_code, r.json()
        except ValueError:
            return r.status_code, None


class LossyTerminal(InProcessTerminal):
    """NSPK processes POST /api/payments, but the first `lose` responses never reach the bank."""

    def __init__(self, tc: TestClient, lose: int) -> None:
        super().__init__(tc)
        self.lose = lose
        self.pay_bodies: list[dict] = []

    def _send(self, method, path, body=None, headers=None):
        result = super()._send(method, path, body, headers)
        if path == "/api/payments":
            self.pay_bodies.append(body)
            if self.lose > 0:
                self.lose -= 1
                raise TerminalUnavailable()  # what _send raises on a timeout / reset connection
        return result


@contextmanager
def use_terminal(terminal_client: TerminalClient):
    from app.main import app

    app.dependency_overrides[get_terminal_client] = lambda: terminal_client
    try:
        yield
    finally:
        app.dependency_overrides.pop(get_terminal_client, None)


def create_invoice(nspk_app: TestClient, merchant_id: str, amount: float, **extra: Any) -> dict:
    r = nspk_app.post("/api/invoices", json={"merchant_id": merchant_id, "amount": amount, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def test_end_to_end_ble_payment(client, nspk_app):
    with use_terminal(InProcessTerminal(nspk_app)):
        assert client.get("/api/ble/nearby").json() == []

        inv = create_invoice(nspk_app, "m-shokoladnitsa", 640, purpose="Заказ №1024")
        found = client.get("/api/ble/nearby")
        assert found.status_code == 200, found.text
        assert [i["invoice_id"] for i in found.json()] == [inv["invoice_id"]]
        item = found.json()[0]
        assert item["category"] == "cafe" and item["amount"] == 640 and item["purpose"] == "Заказ №1024"
        assert item["merchant"]["name"] == "Шоколадница" and item["order_number"] == inv["order_number"]
        assert item["merchant"]["terminal_id"] == inv["merchant"]["terminal_id"]
        assert item["recommendation"]["best"]["card"]["name"] == "Гурман"

        before = tx_count(client)
        paid = client.post("/api/ble/pay", json={"invoice_id": inv["invoice_id"]})
        assert paid.status_code == 201, paid.text
        tx = paid.json()["transaction"]
        assert tx["channel"] == "ble" and tx["mcc"] == "5814" and tx["merchant"] == "Шоколадница"
        assert tx_count(client) == before + 1

        info = nspk_app.get(f"/api/invoices/{inv['invoice_id']}").json()
        assert info["status"] == "paid"
        assert info["payment"]["operation_id"] == tx["operation_id"]
        assert info["payment"]["amount"] == tx["amount"] == 640
        assert client.get("/api/ble/nearby").json() == []  # paid invoice no longer "nearby"

        again = client.post("/api/ble/pay", json={"invoice_id": inv["invoice_id"]})
        assert again.status_code == 409 and again.json()["detail"] == "Счёт уже оплачен"
        assert tx_count(client) == before + 1

        # A new invoice on the same terminal cancels the waiting one.
        first = create_invoice(nspk_app, "m-perekrestok", 100)
        second = create_invoice(nspk_app, "m-perekrestok", 200)
        r = client.post("/api/ble/pay", json={"invoice_id": first["invoice_id"]})
        assert r.status_code == 409 and r.json()["detail"] == "Счёт отменён"
        missing = client.post("/api/ble/pay", json={"invoice_id": "B" + "9" * 31})
        assert missing.status_code == 404 and missing.json()["detail"] == "Счёт не найден"
        assert tx_count(client) == before + 1

    # Wrong bank token at NSPK -> 502 for the user, no transaction written, invoice still waiting.
    with use_terminal(InProcessTerminal(nspk_app, token="wrong")):
        assert client.get("/api/ble/nearby").status_code == 502
        r = client.post("/api/ble/pay", json={"invoice_id": second["invoice_id"]})
        assert r.status_code == 502 and r.json()["detail"] == "Платёжный терминал недоступен"
        assert tx_count(client) == before + 1
        assert nspk_app.get(f"/api/invoices/{second['invoice_id']}").json()["status"] == "waiting"


def test_end_to_end_lost_response_retry(client, nspk_app):
    lossy = LossyTerminal(nspk_app, lose=1)
    with use_terminal(lossy):
        inv = create_invoice(nspk_app, "m-perekrestok", 77)
        before = tx_count(client)
        r = client.post("/api/ble/pay", json={"invoice_id": inv["invoice_id"]})
        assert r.status_code == 201, r.text
        assert len(lossy.pay_bodies) == 2 and lossy.pay_bodies[0] == lossy.pay_bodies[1]
        info = nspk_app.get(f"/api/invoices/{inv['invoice_id']}").json()
        assert info["status"] == "paid"
        assert info["payment"]["operation_id"] == r.json()["transaction"]["operation_id"]
        assert tx_count(client) == before + 1

        # every response lost: 502 "status is being clarified", no bank transaction (residual case)
        lossy.lose, lossy.pay_bodies = 10, []
        inv2 = create_invoice(nspk_app, "m-shokoladnitsa", 5)
        r = client.post("/api/ble/pay", json={"invoice_id": inv2["invoice_id"]})
        assert r.status_code == 502
        assert r.json()["detail"] == "Платёжный терминал недоступен, статус платежа уточняется"
        assert len(lossy.pay_bodies) == 3 and tx_count(client) == before + 1
        assert nspk_app.get(f"/api/invoices/{inv2['invoice_id']}").json()["status"] == "paid"
