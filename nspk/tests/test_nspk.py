import itertools
import re
import sqlite3
import threading
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

TOKEN = {"X-Bank-Token": "demo-bank-token"}
PAYER = "100000000004"
UNKNOWN_ID = "B" + "0" * 31


@pytest.fixture()
def db_file(tmp_path, monkeypatch):
    path = tmp_path / "nspk.db"
    monkeypatch.setenv("NSPK_DB_PATH", str(path))
    monkeypatch.delenv("NSPK_BANK_TOKEN", raising=False)
    return path


@pytest.fixture()
def client(db_file):
    from nspk_app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture()
def shift_clock(monkeypatch):
    """shift_clock(delta) moves the service clock (db.utc_now) forward by delta from the real time."""
    from nspk_app import db

    real_now = db.utc_now

    def shift(delta: timedelta) -> None:
        monkeypatch.setattr(db, "utc_now", lambda: real_now() + delta)

    return shift


def make_invoice(client, **overrides):
    body = {"merchant_id": "m-pyaterochka", "amount": 1500}
    body.update(overrides)
    r = client.post("/api/invoices", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def get_invoice(client, invoice_id):
    r = client.get(f"/api/invoices/{invoice_id}")
    assert r.status_code == 200, r.text
    return r.json()


_REFS = itertools.count(1)


def pay(client, invoice_id, amount, headers=TOKEN, payer_ref=None, payer_bank=PAYER):
    """payer_ref=None -> a fresh idempotency key (a new payment attempt)."""
    return client.post("/api/payments", headers=headers,
                       json={"invoice_id": invoice_id, "amount": amount, "payer_bank": payer_bank,
                             "payer_ref": payer_ref or f"tx-{next(_REFS)}"})


def nearby(client, headers=TOKEN):
    return client.get("/api/nearby", headers=headers)


# ---------- meta ----------

def test_health_and_merchants(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    merchants = client.get("/api/merchants").json()
    assert len(merchants) == 5
    assert len({m["id"] for m in merchants}) == 5
    assert len({m["terminal_id"] for m in merchants}) == 5
    p = next(m for m in merchants if m["id"] == "m-pyaterochka")
    assert p == {"id": "m-pyaterochka", "name": "Пятёрочка", "legal_name": "ООО «Агроторг»",
                 "inn": "7825706086", "mcc": "5411", "city": "Москва",
                 "address": "Строгинский бул., 1, ТЦ «Дарья»", "terminal_id": "10000001"}
    for m in merchants:
        assert re.fullmatch(r"[0-9]{10}", m["inn"]) and re.fullmatch(r"[0-9]{4}", m["mcc"])
        assert re.fullmatch(r"[0-9]{8}", m["terminal_id"])
        assert m["address"].strip()


def test_cashier_page(client):
    r = client.get("/")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert r.headers["cache-control"] == "no-store"
    assert "Касса" in r.text and "Выставить счёт" in r.text and "Bluetooth" in r.text
    assert "innerHTML" not in r.text
    assert not re.search(r"""(src|href)=["']?(https?:)?//""", r.text)  # self-contained
    assert "/api/invoices" in r.text and "/api/qr" not in r.text


def test_qr_endpoints_are_gone(client):
    assert client.post("/api/qr", json={"merchant_id": "m-perekrestok", "type": "static"}).status_code == 404
    assert client.get("/api/qr/AD" + "0" * 30).status_code == 404


# ---------- create / get ----------

def test_create_invoice(client):
    inv = make_invoice(client, purpose="  Заказ №1024  ")
    assert re.fullmatch(r"B[A-Z0-9]{31}", inv["invoice_id"])
    assert inv["status"] == "waiting" and inv["payment"] is None
    assert inv["amount"] == 1500 and inv["currency"] == "RUB" and inv["purpose"] == "Заказ №1024"
    assert inv["merchant"]["id"] == "m-pyaterochka" and inv["merchant"]["terminal_id"] == "10000001"
    assert inv["order_number"] == "000001"
    from datetime import datetime

    created = datetime.fromisoformat(inv["created_at"])
    expires = datetime.fromisoformat(inv["expires_at"])
    assert created.utcoffset() == timedelta(0)
    assert expires - created == timedelta(minutes=5)
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00", inv["created_at"])
    assert get_invoice(client, inv["invoice_id"]) == inv


def test_order_numbers_are_sequential(client):
    numbers = [make_invoice(client, merchant_id=m)["order_number"] for m in ("m-perekrestok", "m-gorzdrav", "m-perekrestok")]
    assert numbers == ["000001", "000002", "000003"]


def test_ids_are_unique(client):
    ids = {make_invoice(client)["invoice_id"] for _ in range(20)}
    assert len(ids) == 20


def test_purpose_empty_or_missing_is_null(client):
    assert make_invoice(client, purpose="")["purpose"] is None
    assert make_invoice(client, purpose="   ")["purpose"] is None
    assert make_invoice(client, purpose=None)["purpose"] is None
    assert make_invoice(client)["purpose"] is None


@pytest.mark.parametrize("body", [
    {"merchant_id": "m-perekrestok"},
    {"merchant_id": "m-perekrestok", "amount": None},
    {"merchant_id": "m-perekrestok", "amount": 0},
    {"merchant_id": "m-perekrestok", "amount": 0.001},
    {"merchant_id": "m-perekrestok", "amount": 10.005},
    {"merchant_id": "m-perekrestok", "amount": 1_000_000.01},
    {"merchant_id": "m-perekrestok", "amount": -5},
    {"merchant_id": "m-perekrestok", "amount": "abc"},
    {"merchant_id": "m-perekrestok", "amount": 5, "purpose": "x" * 141},
    {"merchant_id": "", "amount": 5},
    {"amount": 5},
])
def test_create_validation(client, body):
    assert client.post("/api/invoices", json=body).status_code == 422


@pytest.mark.parametrize("raw", ["NaN", "Infinity", "-Infinity"])
def test_create_rejects_non_finite(client, raw):
    r = client.post("/api/invoices", content='{"merchant_id": "m-perekrestok", "amount": %s}' % raw,
                    headers={"Content-Type": "application/json"})
    assert r.status_code == 422


def test_create_limits_ok(client):
    assert make_invoice(client, amount=0.01)["amount"] == 0.01
    assert make_invoice(client, amount=1_000_000)["amount"] == 1_000_000
    assert make_invoice(client, amount=99.99)["amount"] == 99.99
    assert make_invoice(client, purpose="я" * 140)["purpose"] == "я" * 140


def test_unknown_merchant_404(client):
    r = client.post("/api/invoices", json={"merchant_id": "m-nope", "amount": 10})
    assert r.status_code == 404 and r.json()["detail"] == "ТСП не найдено"


@pytest.mark.parametrize("invoice_id", [UNKNOWN_ID, "garbage", "b" + "0" * 31, "B" + "0" * 30, "A" + "0" * 31])
def test_get_unknown_or_malformed_404(client, invoice_id):
    r = client.get(f"/api/invoices/{invoice_id}")
    assert r.status_code == 404 and r.json()["detail"] == "Счёт не найден"
    r = client.post(f"/api/invoices/{invoice_id}/cancel")
    assert r.status_code == 404 and r.json()["detail"] == "Счёт не найден"


def test_expired_status_is_computed(client, shift_clock):
    inv = make_invoice(client)
    shift_clock(timedelta(minutes=4, seconds=59))
    assert get_invoice(client, inv["invoice_id"])["status"] == "waiting"
    shift_clock(timedelta(minutes=5))
    assert get_invoice(client, inv["invoice_id"])["status"] == "expired"


# ---------- cancel ----------

def test_cancel_waiting(client):
    inv = make_invoice(client)
    r = client.post(f"/api/invoices/{inv['invoice_id']}/cancel")
    assert r.status_code == 200
    assert r.json()["status"] == "cancelled" and r.json()["payment"] is None
    assert get_invoice(client, inv["invoice_id"])["status"] == "cancelled"
    again = client.post(f"/api/invoices/{inv['invoice_id']}/cancel")  # idempotent
    assert again.status_code == 200 and again.json() == r.json()


def test_cancel_expired_returns_as_is(client, shift_clock):
    inv = make_invoice(client)
    shift_clock(timedelta(minutes=6))
    r = client.post(f"/api/invoices/{inv['invoice_id']}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "expired"


def test_cancel_paid_409(client):
    inv = make_invoice(client)
    assert pay(client, inv["invoice_id"], 1500).status_code == 201
    r = client.post(f"/api/invoices/{inv['invoice_id']}/cancel")
    assert r.status_code == 409 and r.json()["detail"] == "Счёт уже оплачен"
    assert get_invoice(client, inv["invoice_id"])["status"] == "paid"


def test_new_invoice_cancels_previous_waiting_of_same_merchant(client):
    first = make_invoice(client, merchant_id="m-perekrestok")
    other_merchant = make_invoice(client, merchant_id="m-gorzdrav")
    second = make_invoice(client, merchant_id="m-perekrestok")
    assert get_invoice(client, first["invoice_id"])["status"] == "cancelled"
    assert get_invoice(client, second["invoice_id"])["status"] == "waiting"
    assert get_invoice(client, other_merchant["invoice_id"])["status"] == "waiting"
    r = pay(client, first["invoice_id"], 1500)
    assert r.status_code == 409 and r.json()["detail"] == "Счёт отменён"


def test_new_invoice_keeps_paid_and_expired_statuses(client, shift_clock):
    paid = make_invoice(client, merchant_id="m-perekrestok")
    assert pay(client, paid["invoice_id"], 1500).status_code == 201
    stale = make_invoice(client, merchant_id="m-perekrestok")
    shift_clock(timedelta(minutes=10))
    make_invoice(client, merchant_id="m-perekrestok")
    assert get_invoice(client, paid["invoice_id"])["status"] == "paid"
    assert get_invoice(client, stale["invoice_id"])["status"] == "expired"


# ---------- nearby ----------

@pytest.mark.parametrize("headers", [{}, {"X-Bank-Token": "wrong"}, {"X-Bank-Token": ""}])
def test_nearby_requires_token(client, headers):
    make_invoice(client)
    r = nearby(client, headers=headers)
    assert r.status_code == 401 and r.json()["detail"] == "Неверный токен банка"


def test_nearby_empty(client):
    r = nearby(client)
    assert r.status_code == 200 and r.json() == []


def test_nearby_only_waiting_newest_first(client, shift_clock):
    expired = make_invoice(client, merchant_id="m-perekrestok")
    shift_clock(timedelta(minutes=5, seconds=1))
    paid = make_invoice(client, merchant_id="m-gorzdrav")
    cancelled = make_invoice(client, merchant_id="m-shokoladnitsa")
    a = make_invoice(client, merchant_id="m-pyaterochka", amount=10)
    b = make_invoice(client, merchant_id="m-vkusvill", amount=20)
    assert pay(client, paid["invoice_id"], 1500).status_code == 201
    assert client.post(f"/api/invoices/{cancelled['invoice_id']}/cancel").status_code == 200

    found = nearby(client).json()
    assert [i["invoice_id"] for i in found] == [b["invoice_id"], a["invoice_id"]]
    assert all(i["status"] == "waiting" for i in found)
    assert found[0] == get_invoice(client, b["invoice_id"])
    assert expired["invoice_id"] not in {i["invoice_id"] for i in found}


def test_nearby_limit_10(client):
    merchants = [m["id"] for m in client.get("/api/merchants").json()][:12]
    created = [make_invoice(client, merchant_id=m)["invoice_id"] for m in merchants]
    found = [i["invoice_id"] for i in nearby(client).json()]
    assert found == list(reversed(created))[:10]


def test_nearby_token_from_env(client, monkeypatch):
    monkeypatch.setenv("NSPK_BANK_TOKEN", "s3cret")
    assert nearby(client).status_code == 401
    assert nearby(client, headers={"X-Bank-Token": "s3cret"}).status_code == 200


# ---------- payments ----------

def test_pay_ok(client):
    inv = make_invoice(client)
    r = pay(client, inv["invoice_id"], 1500)
    assert r.status_code == 201, r.text
    op = r.json()
    assert set(op) == {"operation_id", "invoice_id", "amount", "status", "paid_at"}
    assert op["status"] == "accepted" and op["amount"] == 1500 and op["invoice_id"] == inv["invoice_id"]
    assert re.fullmatch(r"A[A-Z0-9]{31}", op["operation_id"])

    info = get_invoice(client, inv["invoice_id"])
    assert info["status"] == "paid"
    assert info["payment"] == {"operation_id": op["operation_id"], "amount": 1500,
                               "payer_bank": PAYER, "paid_at": op["paid_at"]}
    assert nearby(client).json() == []


def test_pay_already_paid_409(client):
    inv = make_invoice(client)
    assert pay(client, inv["invoice_id"], 1500).status_code == 201
    r = pay(client, inv["invoice_id"], 1500)
    assert r.status_code == 409 and r.json()["detail"] == "Счёт уже оплачен"


def test_pay_cancelled_409(client):
    inv = make_invoice(client)
    client.post(f"/api/invoices/{inv['invoice_id']}/cancel")
    r = pay(client, inv["invoice_id"], 1500)
    assert r.status_code == 409 and r.json()["detail"] == "Счёт отменён"


def test_pay_expired_409(client, shift_clock):
    inv = make_invoice(client)
    shift_clock(timedelta(minutes=5, seconds=1))
    r = pay(client, inv["invoice_id"], 1500)
    assert r.status_code == 409 and r.json()["detail"] == "Срок действия счёта истёк"
    assert get_invoice(client, inv["invoice_id"])["status"] == "expired"


def test_pay_just_before_expiry(client, shift_clock):
    inv = make_invoice(client)
    shift_clock(timedelta(minutes=4, seconds=50))
    assert pay(client, inv["invoice_id"], 1500).status_code == 201


def test_pay_amount_mismatch_422(client):
    inv = make_invoice(client, amount=99.9)
    r = pay(client, inv["invoice_id"], 99.91)
    assert r.status_code == 422 and r.json()["detail"] == "Сумма не совпадает с суммой счёта"
    assert get_invoice(client, inv["invoice_id"])["status"] == "waiting"
    assert pay(client, inv["invoice_id"], 99.9).status_code == 201


@pytest.mark.parametrize("headers", [{}, {"X-Bank-Token": "wrong"}, {"X-Bank-Token": ""}])
def test_pay_wrong_token_401(client, headers):
    inv = make_invoice(client)
    r = pay(client, inv["invoice_id"], 1500, headers=headers)
    assert r.status_code == 401 and r.json()["detail"] == "Неверный токен банка"
    assert get_invoice(client, inv["invoice_id"])["status"] == "waiting"


def test_pay_unknown_invoice_404(client):
    r = pay(client, UNKNOWN_ID, 10)
    assert r.status_code == 404 and r.json()["detail"] == "Счёт не найден"


def test_pay_validation_422(client):
    inv = make_invoice(client)
    iid = inv["invoice_id"]
    bad = [
        {"invoice_id": iid, "amount": 1500, "payer_bank": "123"},
        {"invoice_id": iid, "amount": 1500, "payer_bank": "10000000000a"},
        {"invoice_id": "bad", "amount": 1500, "payer_bank": PAYER},
        {"invoice_id": "A" + "0" * 31, "amount": 1500, "payer_bank": PAYER},
        {"invoice_id": iid, "amount": 0, "payer_bank": PAYER},
        {"invoice_id": iid, "amount": 1500.001, "payer_bank": PAYER},
        {"invoice_id": iid, "amount": 1_000_001, "payer_bank": PAYER},
        {"invoice_id": iid, "amount": 1500, "payer_bank": PAYER, "payer_ref": ""},
        {"invoice_id": iid, "amount": 1500, "payer_bank": PAYER, "payer_ref": "x" * 65},
        {"amount": 1500, "payer_bank": PAYER},
    ]
    for body in bad:
        assert client.post("/api/payments", headers=TOKEN, json=body).status_code == 422, body
    assert get_invoice(client, iid)["status"] == "waiting"


def test_pay_without_payer_ref(client):
    inv = make_invoice(client)
    r = client.post("/api/payments", headers=TOKEN,
                    json={"invoice_id": inv["invoice_id"], "amount": 1500, "payer_bank": PAYER})
    assert r.status_code == 201


# ---------- idempotency (payer_bank, payer_ref) ----------

def test_idempotent_replay_after_paid(client):
    inv = make_invoice(client)
    first = pay(client, inv["invoice_id"], 1500, payer_ref="ref-a")
    assert first.status_code == 201
    again = pay(client, inv["invoice_id"], 1500, payer_ref="ref-a")  # invoice is already paid
    assert again.status_code == 201 and again.json() == first.json()
    assert get_invoice(client, inv["invoice_id"])["payment"]["operation_id"] == first.json()["operation_id"]

    other = pay(client, inv["invoice_id"], 1500, payer_ref="ref-b")  # a different payment attempt
    assert other.status_code == 409 and other.json()["detail"] == "Счёт уже оплачен"


def test_idempotent_replay_after_expiry(client, shift_clock):
    inv = make_invoice(client)
    first = pay(client, inv["invoice_id"], 1500, payer_ref="ref-e")
    shift_clock(timedelta(minutes=20))
    again = pay(client, inv["invoice_id"], 1500, payer_ref="ref-e")
    assert again.status_code == 201 and again.json() == first.json()


def test_idempotency_key_conflict_409(client):
    paid = make_invoice(client, merchant_id="m-perekrestok")
    other = make_invoice(client, merchant_id="m-gorzdrav")
    assert pay(client, paid["invoice_id"], 1500, payer_ref="ref-c").status_code == 201
    # same key, different amount / different invoice -> conflict, nothing paid
    r = pay(client, paid["invoice_id"], 1501, payer_ref="ref-c")
    assert r.status_code == 409 and r.json()["detail"] == "Конфликт идемпотентного ключа"
    r = pay(client, other["invoice_id"], 1500, payer_ref="ref-c")
    assert r.status_code == 409 and r.json()["detail"] == "Конфликт идемпотентного ключа"
    assert get_invoice(client, other["invoice_id"])["status"] == "waiting"
    assert pay(client, other["invoice_id"], 1500, payer_ref="ref-d").status_code == 201


def test_idempotency_key_is_per_payer_bank(client):
    a_inv = make_invoice(client, merchant_id="m-perekrestok")
    b_inv = make_invoice(client, merchant_id="m-gorzdrav")
    a = pay(client, a_inv["invoice_id"], 1500, payer_ref="same")
    b = pay(client, b_inv["invoice_id"], 1500, payer_ref="same", payer_bank="100000000005")
    assert a.status_code == b.status_code == 201
    assert b.json()["operation_id"] != a.json()["operation_id"]


def test_rejected_payment_does_not_store_key(client):
    inv = make_invoice(client, amount=50)
    assert pay(client, inv["invoice_id"], 49, payer_ref="ref-x").status_code == 422
    assert pay(client, inv["invoice_id"], 50, payer_ref="ref-x").status_code == 201


# ---------- concurrency ----------

def test_concurrent_payments_of_one_invoice(client):
    inv = make_invoice(client)
    barrier = threading.Barrier(2)
    results: list[int] = []

    def worker(ref: str) -> None:
        barrier.wait()
        results.append(pay(client, inv["invoice_id"], 1500, payer_ref=ref).status_code)

    threads = [threading.Thread(target=worker, args=(f"ref-{i}",)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    assert sorted(results) == [201, 409]


def test_concurrent_direct_db_payments(client):
    """Two separate connections race through write_tx + pay: exactly one wins."""
    from nspk_app import db

    inv = make_invoice(client)
    barrier = threading.Barrier(2)
    results: list[str] = []

    def worker(ref: str) -> None:
        conn = db.connect()
        try:
            barrier.wait()
            with db.write_tx(conn):
                db.pay(conn, invoice_id=inv["invoice_id"], amount=1500, payer_bank=PAYER, payer_ref=ref)
            results.append("ok")
        except db.Conflict:
            results.append("conflict")
        finally:
            conn.close()

    threads = [threading.Thread(target=worker, args=(f"r{i}",)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    assert sorted(results) == ["conflict", "ok"]


# ---------- legacy QR tables ----------

LEGACY_SCHEMA = """
CREATE TABLE qr_codes (
    qrc_id TEXT PRIMARY KEY, type TEXT NOT NULL, merchant_id TEXT NOT NULL, amount_kopecks INTEGER,
    purpose TEXT, payload TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT, paid_at TEXT
);
CREATE TABLE payments (
    operation_id TEXT PRIMARY KEY, qrc_id TEXT NOT NULL REFERENCES qr_codes(qrc_id),
    amount_kopecks INTEGER NOT NULL, payer_bank TEXT NOT NULL, payer_ref TEXT, paid_at TEXT NOT NULL
);
CREATE INDEX ix_payments_qrc_id ON payments(qrc_id, paid_at);
CREATE TABLE payment_keys (
    payer_bank TEXT NOT NULL, payer_ref TEXT NOT NULL,
    operation_id TEXT NOT NULL REFERENCES payments(operation_id), PRIMARY KEY (payer_bank, payer_ref)
);
INSERT INTO qr_codes VALUES ('AD' || '0000000000000000000000000000AA', 'dynamic', 'm-perekrestok', 150000, NULL,
    'https://qr.nspk.demo/x', '2026-01-01T00:00:00+00:00', '2026-01-01T00:15:00+00:00',
    '2026-01-01T00:01:00+00:00');
INSERT INTO payments VALUES ('A' || '000000000000000000000000000000B', 'AD0000000000000000000000000000AA',
    150000, '100000000004', 'old-ref', '2026-01-01T00:01:00+00:00');
INSERT INTO payment_keys VALUES ('100000000004', 'old-ref', 'A000000000000000000000000000000B');
"""


def _dump_legacy(path) -> dict:
    conn = sqlite3.connect(path)
    try:
        return {t: conn.execute(f"SELECT * FROM {t} ORDER BY rowid").fetchall()  # noqa: S608 (constant names)
                for t in ("qr_codes", "payments", "payment_keys")}
    finally:
        conn.close()


def test_legacy_tables_untouched(db_file):
    conn = sqlite3.connect(db_file)
    conn.executescript(LEGACY_SCHEMA)
    conn.close()
    before = _dump_legacy(db_file)
    assert all(len(rows) == 1 for rows in before.values())

    from nspk_app.main import app

    with TestClient(app) as c:
        inv = make_invoice(c)
        assert pay(c, inv["invoice_id"], 1500, payer_ref="old-ref").status_code == 201  # separate key space
        assert get_invoice(c, inv["invoice_id"])["status"] == "paid"

    assert _dump_legacy(db_file) == before
    conn = sqlite3.connect(db_file)
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    conn.close()
    assert {"qr_codes", "payments", "payment_keys", "invoices", "invoice_payments",
            "invoice_payment_keys"} <= tables


def test_fresh_db_has_no_legacy_tables(client, db_file):
    conn = sqlite3.connect(db_file)
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    conn.close()
    assert not tables & {"qr_codes", "payments", "payment_keys"}
