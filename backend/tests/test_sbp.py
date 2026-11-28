import math
import re
import sqlite3
import sys
from contextlib import contextmanager
from pathlib import Path
from typing import Optional

import pytest
from fastapi.testclient import TestClient

from app import db
from app.mcc import category_for_mcc
from app.sbp import (
    InvalidQr, NspkClient, NspkPayment, NspkQr, NspkUnavailable, NspkUncertain, QrAlreadyPaid, QrExpired,
    QrNotFound, crc16, get_nspk_client, parse_payload,
)
from tests.conftest import card_payload

STATIC_ID = "AS" + "1" * 30
DYN_ID = "AD" + "2" * 30
OP_ID = "A" + "Z" * 31


def link(qrc_id: str, query: str, host: str = "qr.nspk.demo", crc: Optional[str] = None) -> str:
    body = f"https://{host}/{qrc_id}?{query}"
    return f"{body}&crc={crc if crc is not None else f'{crc16(body):04X}'}"


def dyn_link(qrc_id: str = DYN_ID, sum_kop: int = 150000) -> str:
    return link(qrc_id, f"type=02&bank=100000000111&sum={sum_kop}&cur=RUB")


def static_link(qrc_id: str = STATIC_ID) -> str:
    return link(qrc_id, "type=01&bank=100000000111&cur=RUB")


# ---------- parser ----------

def test_crc_vector():
    assert crc16("123456789") == 0x29B1


def test_parse_valid_dynamic_and_static():
    qr = parse_payload(dyn_link())
    assert (qr.qrc_id, qr.type, qr.sum_kopecks, qr.bank) == (DYN_ID, "dynamic", 150000, "100000000111")
    qr = parse_payload("  " + static_link() + "\n")
    assert (qr.qrc_id, qr.type, qr.sum_kopecks) == (STATIC_ID, "static", None)


def test_parse_host_from_env(monkeypatch):
    monkeypatch.setenv("NSPK_QR_HOST", "qr.other.test")
    with pytest.raises(InvalidQr):
        parse_payload(dyn_link())  # default host no longer accepted
    other = link(DYN_ID, "type=02&bank=100000000111&sum=1&cur=RUB", host="qr.other.test")
    assert parse_payload(other).sum_kopecks == 1


@pytest.mark.parametrize("payload", [
    "",
    "hello",
    "https://example.com",
    link(DYN_ID, "type=02&bank=100000000111&sum=150000&cur=RUB", host="evil.example"),      # bad host
    link(DYN_ID, "type=02&bank=100000000111&sum=150000&cur=RUB", host="qr.nspk.demo.evil.io"),
    link(DYN_ID, "type=02&bank=100000000111&sum=150000&cur=RUB", crc="0000"),                # bad crc
    dyn_link().replace("sum=150000", "sum=100"),                                             # tampered sum
    dyn_link().replace("https://", "http://"),                                               # scheme
    link(STATIC_ID, "type=02&bank=100000000111&sum=150000&cur=RUB"),                         # AS + type 02
    link(DYN_ID, "type=01&bank=100000000111&cur=RUB"),                                       # AD + type 01
    link(STATIC_ID, "type=01&bank=100000000111&sum=100&cur=RUB"),                            # sum on static
    link(DYN_ID, "type=02&bank=100000000111&cur=RUB"),                                       # no sum on dynamic
    link(DYN_ID, "type=02&bank=100000000111&sum=150000&cur=RUB&x=1"),                        # extra param
    link(DYN_ID, "bank=100000000111&type=02&sum=150000&cur=RUB"),                            # wrong order
    link(DYN_ID, "type=02&type=02&bank=100000000111&sum=150000&cur=RUB"),                    # duplicate
    link(DYN_ID, "type=02&bank=100000000111&sum=150000&cur=USD"),                            # currency
    link(DYN_ID, "type=02&bank=12345&sum=150000&cur=RUB"),                                   # bank format
    link(DYN_ID, "type=02&bank=100000000111&sum=0&cur=RUB"),                                 # zero sum
    link(DYN_ID, "type=02&bank=100000000111&sum=0150&cur=RUB"),                              # leading zero
    link(DYN_ID, "type=02&bank=100000000111&sum=-5&cur=RUB"),
    link(DYN_ID, "type=02&bank=100000000111&sum=100000001&cur=RUB"),                         # > 1 000 000 RUB
    link(DYN_ID, "type=03&bank=100000000111&cur=RUB"),                                       # unknown type
    link("AD" + "a" * 30, "type=02&bank=100000000111&sum=1&cur=RUB"),                        # id charset
    link("AD" + "2" * 29, "type=02&bank=100000000111&sum=1&cur=RUB"),                        # id length
    link(DYN_ID + "/x", "type=02&bank=100000000111&sum=1&cur=RUB"),                          # extra path
    dyn_link() + "&crc=ABCD",
    dyn_link() + "#frag",
    "https://qr.nspk.demo/" + DYN_ID,
    "x" * 600,
])
def test_parse_invalid(payload):
    with pytest.raises(InvalidQr):
        parse_payload(payload)


def test_parse_rejects_lowercase_crc():
    payload = next(p for p in (dyn_link(sum_kop=k) for k in range(1, 100)) if not p[-4:].isdigit())
    assert parse_payload(payload).type == "dynamic"
    with pytest.raises(InvalidQr):
        parse_payload(payload[:-4] + payload[-4:].lower())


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


# ---------- fake NSPK ----------

def _merchant(name: str, mcc: str) -> dict:
    return {"id": "m-x", "name": name, "legal_name": f"ООО «{name}» (демо)", "inn": "7700000001",
            "mcc": mcc, "city": "Москва"}


class FakeNspk:
    """Duck-typed stand-in for NspkClient; `pay` is idempotent by payer_ref like the real NSPK."""

    def __init__(self) -> None:
        self.qrs: dict[str, NspkQr] = {}
        self.payments: list[dict] = []          # payments NSPK actually accepted
        self.calls: list[dict] = []             # every pay() request
        self.pay_error: Optional[Exception] = None
        self.lose_responses = 0                 # accept the payment, then "lose" the response N times
        self.down = False
        self.check_unlocked = False             # get_qr asserts the bank DB write lock is free
        self._by_ref: dict[str, NspkPayment] = {}

    def add(self, qrc_id: str, qr_type: str, amount: Optional[float], name: str = "Пятёрочка",
            mcc: str = "5411", status: str = "active", purpose: Optional[str] = None) -> None:
        self.qrs[qrc_id] = NspkQr(
            qrc_id=qrc_id, type=qr_type, payload="", merchant=_merchant(name, mcc), amount=amount,
            currency="RUB", purpose=purpose, status=status, created_at="2026-01-01T00:00:00+00:00",
            expires_at=None,
        )

    def get_qr(self, qrc_id: str) -> NspkQr:
        if self.check_unlocked:
            probe = sqlite3.connect(db.db_path(), timeout=0)
            try:
                probe.execute("BEGIN IMMEDIATE")  # raises "database is locked" if the bank holds the lock
                probe.execute("ROLLBACK")
            finally:
                probe.close()
        if self.down:
            raise NspkUnavailable()
        if qrc_id not in self.qrs:
            raise QrNotFound()
        return self.qrs[qrc_id]

    def pay(self, qrc_id: str, amount: float, payer_ref: str) -> NspkPayment:
        self.calls.append({"qrc_id": qrc_id, "amount": amount, "payer_ref": payer_ref})
        if self.pay_error is not None:
            raise self.pay_error
        op = self._by_ref.get(payer_ref)
        if op is None:
            op_id = OP_ID if not self.payments else "A" + f"{len(self.payments):031d}"
            op = NspkPayment(operation_id=op_id, qrc_id=qrc_id, amount=amount, status="accepted",
                             paid_at="2026-01-01T00:00:00+00:00")
            self._by_ref[payer_ref] = op
            self.payments.append({"qrc_id": qrc_id, "amount": amount, "payer_ref": payer_ref})
        if self.lose_responses > 0:
            self.lose_responses -= 1
            raise NspkUncertain()
        return op


@pytest.fixture(autouse=True)
def no_retry_pause(monkeypatch):
    from app.routers import qr as qr_router

    monkeypatch.setattr(qr_router, "PAY_RETRY_BACKOFF_S", (0, 0))


@pytest.fixture()
def nspk(client):
    from app.main import app

    fake = FakeNspk()
    app.dependency_overrides[get_nspk_client] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_nspk_client, None)


def tx_count(client) -> int:
    return len(client.get("/api/transactions", params={"limit": 200}).json())


# ---------- resolve ----------

def test_resolve_dynamic(client, nspk):
    nspk.add(DYN_ID, "dynamic", 1500.0, purpose="Заказ 7")
    r = client.post("/api/qr/resolve", json={"payload": dyn_link()})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["qrc_id"] == DYN_ID and body["qr_type"] == "dynamic" and body["category"] == "groceries"
    assert body["amount"] == 1500 and body["purpose"] == "Заказ 7"
    assert body["merchant"] == {k: v for k, v in _merchant("Пятёрочка", "5411").items() if k != "id"}
    rec = body["recommendation"]
    assert rec["category"] == "groceries" and rec["amount"] == 1500
    assert rec["best"]["card"]["name"] == "Кэшбэк Плюс"


def test_resolve_static_has_no_recommendation(client, nspk):
    nspk.add(STATIC_ID, "static", None, name="Лукойл", mcc="5541")
    body = client.post("/api/qr/resolve", json={"payload": static_link()}).json()
    assert body["qr_type"] == "static" and body["amount"] is None
    assert body["category"] == "fuel" and body["recommendation"] is None


def test_resolve_errors(client, nspk):
    def detail(payload: str, code: int) -> str:
        r = client.post("/api/qr/resolve", json={"payload": payload})
        assert r.status_code == code, r.text
        return r.json()["detail"]

    assert detail("https://example.com/", 422) == "Это не QR-код СБП"
    assert detail(dyn_link(), 404) == "QR-код не найден"

    nspk.add(DYN_ID, "dynamic", 999.0)  # NSPK amount differs from the sum in the link
    assert detail(dyn_link(), 422) == "Это не QR-код СБП"

    nspk.add(DYN_ID, "dynamic", 1500.0, status="paid")
    assert detail(dyn_link(), 409) == "QR-код уже оплачен"
    nspk.add(DYN_ID, "dynamic", 1500.0, status="expired")
    assert detail(dyn_link(), 409) == "Срок действия QR-кода истёк"

    nspk.down = True
    assert detail(dyn_link(), 502) == "Сервис СБП недоступен"

    assert client.post("/api/qr/resolve", json={"payload": ""}).status_code == 422
    assert client.post("/api/qr/resolve", json={"payload": "x" * 513}).status_code == 422


# ---------- pay ----------

def test_pay_dynamic_best_card_by_mcc(client, nspk):
    nspk.add(DYN_ID, "dynamic", 1000.0, name="Лукойл", mcc="5541")
    before = tx_count(client)
    r = client.post("/api/qr/pay", json={"qrc_id": DYN_ID, "amount": 1})  # amount ignored for dynamic
    assert r.status_code == 201, r.text
    tx = r.json()["transaction"]
    assert tx["card_name"] == "Мир Выгода" and tx["category"] == "fuel" and tx["merchant"] == "Лукойл"
    assert tx["amount"] == 1000 and tx["reward"] == 50 and tx["was_optimal"] is True
    assert tx["channel"] == "sbp_qr" and tx["mcc"] == "5541" and tx["operation_id"] == OP_ID
    assert r.json()["recommendation"]["best"]["card"]["name"] == "Мир Выгода"
    assert len(nspk.payments) == 1 and nspk.calls == nspk.payments
    assert nspk.payments[0]["qrc_id"] == DYN_ID and nspk.payments[0]["amount"] == 1000.0
    assert re.fullmatch(r"[0-9a-f]{32}", nspk.payments[0]["payer_ref"])
    assert tx_count(client) == before + 1
    assert client.get("/api/transactions").json()[0] == tx


def test_pay_explicit_card(client, nspk):
    nspk.add(DYN_ID, "dynamic", 200.0)
    card = next(c for c in client.get("/api/cards").json() if c["name"] == "Гурман")
    r = client.post("/api/qr/pay", json={"qrc_id": DYN_ID, "card_id": card["id"]})
    assert r.status_code == 201
    tx = r.json()["transaction"]
    assert tx["card_id"] == card["id"] and tx["was_optimal"] is False


def test_pay_static_requires_amount(client, nspk):
    nspk.add(STATIC_ID, "static", None)
    before = tx_count(client)
    r = client.post("/api/qr/pay", json={"qrc_id": STATIC_ID})
    assert r.status_code == 422 and r.json()["detail"] == "Укажите сумму платежа"
    r = client.post("/api/qr/pay", json={"qrc_id": STATIC_ID, "amount": 10.005})
    assert r.status_code == 422
    r = client.post("/api/qr/pay", json={"qrc_id": STATIC_ID, "amount": 1234.565})
    assert r.status_code == 422
    assert r.json()["detail"][0]["msg"] == "Value error, Сумма должна быть в рублях с точностью до копеек"
    assert client.post("/api/qr/pay", json={"qrc_id": STATIC_ID, "amount": 1_000_000.01}).status_code == 422
    assert tx_count(client) == before and nspk.payments == []

    r = client.post("/api/qr/pay", json={"qrc_id": STATIC_ID, "amount": 250.5})
    assert r.status_code == 201
    assert r.json()["transaction"]["amount"] == 250.5 and nspk.payments[0]["amount"] == 250.5


@pytest.mark.parametrize("error, code, message", [
    (QrAlreadyPaid(), 409, "QR-код уже оплачен"),
    (QrExpired(), 409, "Срок действия QR-кода истёк"),
    (NspkUnavailable(), 502, "Сервис СБП недоступен"),  # definite rejection (e.g. 401), not retried
    (NspkUncertain(), 502, "Сервис СБП недоступен, статус платежа уточняется"),  # all retries ambiguous
])
def test_pay_nspk_failure_rolls_back(client, nspk, error, code, message):
    nspk.add(DYN_ID, "dynamic", 500.0)
    nspk.pay_error = error
    before = tx_count(client)
    stats_before = client.get("/api/stats").json()
    r = client.post("/api/qr/pay", json={"qrc_id": DYN_ID})
    assert r.status_code == code and r.json()["detail"] == message
    assert tx_count(client) == before
    assert client.get("/api/stats").json() == stats_before
    refs = {c["payer_ref"] for c in nspk.calls}
    assert len(refs) == 1  # retries (if any) reuse the same idempotency key
    assert len(nspk.calls) == (3 if isinstance(error, NspkUncertain) else 1)


def test_pay_lost_response_is_retried_idempotently(client, nspk):
    nspk.add(DYN_ID, "dynamic", 500.0)
    nspk.lose_responses = 1
    before = tx_count(client)
    r = client.post("/api/qr/pay", json={"qrc_id": DYN_ID})
    assert r.status_code == 201, r.text
    assert r.json()["transaction"]["operation_id"] == OP_ID
    assert len(nspk.calls) == 2 and nspk.calls[0] == nspk.calls[1]  # same body, same payer_ref
    assert len(nspk.payments) == 1
    assert tx_count(client) == before + 1


def test_pay_each_attempt_has_new_payer_ref(client, nspk):
    nspk.add(STATIC_ID, "static", None)
    for _ in range(2):
        assert client.post("/api/qr/pay", json={"qrc_id": STATIC_ID, "amount": 10}).status_code == 201
    assert len({p["payer_ref"] for p in nspk.payments}) == 2


def test_pay_resolves_qr_outside_db_lock(client, nspk):
    nspk.add(DYN_ID, "dynamic", 500.0)
    nspk.check_unlocked = True
    assert client.post("/api/qr/pay", json={"qrc_id": DYN_ID}).status_code == 201


def test_pay_db_locked_503(client, nspk, monkeypatch):
    from app.routers import qr as qr_router

    @contextmanager
    def locked(_conn):
        raise sqlite3.OperationalError("database is locked")
        yield  # pragma: no cover

    nspk.add(DYN_ID, "dynamic", 500.0)
    monkeypatch.setattr(qr_router.db, "write_tx", locked)
    r = client.post("/api/qr/pay", json={"qrc_id": DYN_ID})
    assert r.status_code == 503 and r.json()["detail"] == "Сервис временно занят, повторите попытку"
    assert nspk.calls == []


def test_pay_status_checked_before_paying(client, nspk):
    nspk.add(DYN_ID, "dynamic", 500.0, status="paid")
    assert client.post("/api/qr/pay", json={"qrc_id": DYN_ID}).status_code == 409
    nspk.add(DYN_ID, "dynamic", 500.0, status="expired")
    assert client.post("/api/qr/pay", json={"qrc_id": DYN_ID}).status_code == 409
    assert client.post("/api/qr/pay", json={"qrc_id": "AD" + "9" * 30}).status_code == 404
    nspk.down = True
    before = tx_count(client)
    assert client.post("/api/qr/pay", json={"qrc_id": DYN_ID}).status_code == 502
    assert nspk.payments == [] and tx_count(client) == before


def test_pay_card_errors(client, nspk):
    nspk.add(DYN_ID, "dynamic", 500.0)
    assert client.post("/api/qr/pay", json={"qrc_id": DYN_ID, "card_id": 9999}).status_code == 404
    card = client.post("/api/cards", json=card_payload(is_active=False)).json()
    assert client.post("/api/qr/pay", json={"qrc_id": DYN_ID, "card_id": card["id"]}).status_code == 422
    assert client.post("/api/qr/pay", json={"qrc_id": "bad"}).status_code == 422
    assert nspk.payments == []


def test_pay_no_active_cards(empty_client, nspk):
    nspk.add(DYN_ID, "dynamic", 500.0)
    r = empty_client.post("/api/qr/pay", json={"qrc_id": DYN_ID})
    assert r.status_code == 409 and nspk.payments == []


def test_manual_payment_channel(client):
    r = client.post("/api/payments", json={"amount": 100, "category": "other", "merchant": "X"})
    tx = r.json()["transaction"]
    assert tx["channel"] == "manual" and tx["mcc"] is None and tx["operation_id"] is None


# ---------- NspkClient response mapping (no network) ----------

class ScriptedClient(NspkClient):
    def __init__(self, status: int, data, exc: Optional[Exception] = None) -> None:
        super().__init__("http://nspk.invalid", "t")
        self.status, self.data, self.exc = status, data, exc

    def _send(self, method, path, body=None, headers=None):
        if self.exc:
            raise self.exc
        return self.status, self.data


@pytest.mark.parametrize("status, data, expected", [
    (404, {"detail": "x"}, QrNotFound),
    (409, {"detail": "Срок действия QR-кода истёк"}, QrExpired),
    (409, {"detail": "QR-код уже оплачен"}, QrAlreadyPaid),
    (409, {"detail": "Конфликт идемпотентного ключа"}, NspkUnavailable),
    (401, {"detail": "x"}, NspkUnavailable),
    (400, None, NspkUnavailable),
    (500, None, NspkUncertain),
    (201, {"unexpected": True}, NspkUncertain),
    (201, {"operation_id": OP_ID, "qrc_id": DYN_ID, "amount": math.nan, "status": "accepted",
           "paid_at": "x"}, NspkUncertain),
    (201, {"operation_id": OP_ID, "qrc_id": DYN_ID, "amount": 2.0, "status": "accepted",
           "paid_at": "x"}, NspkUncertain),  # amount differs from the request
])
def test_client_pay_mapping(status, data, expected):
    with pytest.raises(expected) as info:
        ScriptedClient(status, data).pay(DYN_ID, 1.0, payer_ref="r")
    # only an unknown outcome may be retried; definite rejections must not be NspkUncertain
    assert isinstance(info.value, NspkUncertain) == (expected is NspkUncertain)


def test_client_pay_network_error_is_uncertain():
    with pytest.raises(NspkUncertain):
        ScriptedClient(0, None, exc=NspkUnavailable()).pay(DYN_ID, 1.0, payer_ref="r")
    ok = {"operation_id": OP_ID, "qrc_id": DYN_ID, "amount": 1.0, "status": "accepted", "paid_at": "x"}
    assert ScriptedClient(201, ok).pay(DYN_ID, 1.0, payer_ref="r").operation_id == OP_ID


def test_client_get_qr_nan_amount_is_unavailable():
    qr = {"qrc_id": DYN_ID, "type": "dynamic", "payload": "", "merchant": _merchant("X", "5411"),
          "amount": math.inf, "currency": "RUB", "purpose": None, "status": "active",
          "created_at": "x", "expires_at": None}
    with pytest.raises(NspkUnavailable):
        ScriptedClient(200, qr).get_qr(DYN_ID)


def test_client_network_error_is_unavailable():
    # Port 9 on localhost is (practically) never listening: connection refused -> NspkUnavailable.
    with pytest.raises(NspkUnavailable):
        NspkClient("http://127.0.0.1:9", "t", timeout=2).get_qr(DYN_ID)
    with pytest.raises(NspkUnavailable):
        ScriptedClient(200, {"bad": 1}).get_qr(DYN_ID)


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
    pytest.importorskip("segno")
    monkeypatch.syspath_prepend(str(NSPK_DIR))
    monkeypatch.setenv("NSPK_DB_PATH", str(tmp_path / "nspk.db"))
    monkeypatch.delenv("NSPK_BANK_TOKEN", raising=False)
    from nspk_app.main import app

    with TestClient(app) as c:
        yield c


class InProcessNspk(NspkClient):
    """Real NspkClient (including all response mapping); only the transport goes to a TestClient."""

    def __init__(self, tc: TestClient, token: str = "demo-bank-token") -> None:
        super().__init__("http://nspk.local", token)
        self.tc = tc

    def _send(self, method, path, body=None, headers=None):
        r = self.tc.request(method, path, json=body, headers=headers or {})
        try:
            return r.status_code, r.json()
        except ValueError:
            return r.status_code, None


def test_end_to_end_dynamic_qr(client, nspk_app):
    from app.main import app

    app.dependency_overrides[get_nspk_client] = lambda: InProcessNspk(nspk_app)
    try:
        qr = nspk_app.post("/api/qr", json={"merchant_id": "m-shokoladnitsa", "type": "dynamic",
                                            "amount": 640}).json()
        resolved = client.post("/api/qr/resolve", json={"payload": qr["payload"]})
        assert resolved.status_code == 200, resolved.text
        assert resolved.json()["category"] == "cafe"
        assert resolved.json()["recommendation"]["best"]["card"]["name"] == "Гурман"

        paid = client.post("/api/qr/pay", json={"qrc_id": qr["qrc_id"]})
        assert paid.status_code == 201, paid.text
        tx = paid.json()["transaction"]
        info = nspk_app.get(f"/api/qr/{qr['qrc_id']}").json()
        assert info["status"] == "paid"
        assert info["last_payment"]["operation_id"] == tx["operation_id"]
        assert info["last_payment"]["amount"] == tx["amount"] == 640

        before = tx_count(client)
        again = client.post("/api/qr/pay", json={"qrc_id": qr["qrc_id"]})
        assert again.status_code == 409 and again.json()["detail"] == "QR-код уже оплачен"
        assert client.post("/api/qr/resolve", json={"payload": qr["payload"]}).status_code == 409
        assert tx_count(client) == before

        # Wrong bank token at NSPK -> 502 for the user and no transaction written.
        app.dependency_overrides[get_nspk_client] = lambda: InProcessNspk(nspk_app, token="wrong")
        static = nspk_app.post("/api/qr", json={"merchant_id": "m-ozon", "type": "static"}).json()
        r = client.post("/api/qr/pay", json={"qrc_id": static["qrc_id"], "amount": 100})
        assert r.status_code == 502 and tx_count(client) == before
    finally:
        app.dependency_overrides.pop(get_nspk_client, None)


class LossyNspk(InProcessNspk):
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
                raise NspkUnavailable()  # what _send raises on a timeout / reset connection
        return result


def test_end_to_end_lost_response_retry(client, nspk_app):
    from app.main import app

    lossy = LossyNspk(nspk_app, lose=1)
    app.dependency_overrides[get_nspk_client] = lambda: lossy
    try:
        qr = nspk_app.post("/api/qr", json={"merchant_id": "m-ozon", "type": "dynamic", "amount": 77}).json()
        before = tx_count(client)
        r = client.post("/api/qr/pay", json={"qrc_id": qr["qrc_id"]})
        assert r.status_code == 201, r.text
        assert len(lossy.pay_bodies) == 2 and lossy.pay_bodies[0] == lossy.pay_bodies[1]
        info = nspk_app.get(f"/api/qr/{qr['qrc_id']}").json()
        assert info["status"] == "paid"
        assert info["last_payment"]["operation_id"] == r.json()["transaction"]["operation_id"]
        assert tx_count(client) == before + 1

        # every response lost: 502 "status is being clarified", no bank transaction (residual case)
        lossy.lose, lossy.pay_bodies = 10, []
        qr2 = nspk_app.post("/api/qr", json={"merchant_id": "m-ozon", "type": "dynamic", "amount": 5}).json()
        r = client.post("/api/qr/pay", json={"qrc_id": qr2["qrc_id"]})
        assert r.status_code == 502
        assert r.json()["detail"] == "Сервис СБП недоступен, статус платежа уточняется"
        assert len(lossy.pay_bodies) == 3 and tx_count(client) == before + 1
        assert nspk_app.get(f"/api/qr/{qr2['qrc_id']}").json()["status"] == "paid"
    finally:
        app.dependency_overrides.pop(get_nspk_client, None)
