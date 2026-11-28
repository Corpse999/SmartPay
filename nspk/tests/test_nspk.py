import itertools
import re
import threading
from datetime import timedelta
from urllib.parse import parse_qsl, urlsplit

import pytest
from fastapi.testclient import TestClient

from nspk_app.crc import crc16, crc16_hex

TOKEN = {"X-Bank-Token": "demo-bank-token"}
PAYER = "100000000004"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("NSPK_DB_PATH", str(tmp_path / "nspk.db"))
    monkeypatch.delenv("NSPK_BANK_TOKEN", raising=False)
    monkeypatch.delenv("NSPK_QR_HOST", raising=False)
    from nspk_app.main import app

    with TestClient(app) as c:
        yield c


def make_qr(client, **overrides):
    body = {"merchant_id": "m-pyaterochka", "type": "dynamic", "amount": 1500}
    body.update(overrides)
    r = client.post("/api/qr", json=body)
    assert r.status_code == 201, r.text
    return r.json()


_REFS = itertools.count(1)


def pay(client, qrc_id, amount, headers=TOKEN):
    """A new payment attempt each call (fresh idempotency key)."""
    return client.post("/api/payments", headers=headers,
                       json={"qrc_id": qrc_id, "amount": amount, "payer_bank": PAYER,
                             "payer_ref": f"tx-{next(_REFS)}"})


# ---------- CRC / payload ----------

def test_crc_test_vector():
    assert crc16("123456789") == 0x29B1
    assert crc16_hex("123456789") == "29B1"
    assert crc16_hex("") == "FFFF"


def test_payload_format_and_crc(client):
    qr = make_qr(client, amount=1234.5)
    payload = qr["payload"]
    assert re.fullmatch(
        r"https://qr\.nspk\.demo/AD[A-Z0-9]{30}\?type=02&bank=100000000111&sum=123450&cur=RUB&crc=[0-9A-F]{4}",
        payload,
    )
    body, crc = payload.rsplit("&crc=", 1)
    assert crc == crc16_hex(body)
    parts = urlsplit(payload)
    assert parts.path == "/" + qr["qrc_id"]
    assert [k for k, _ in parse_qsl(parts.query)] == ["type", "bank", "sum", "cur", "crc"]

    static = make_qr(client, type="static", amount=None)
    assert re.fullmatch(
        r"https://qr\.nspk\.demo/AS[A-Z0-9]{30}\?type=01&bank=100000000111&cur=RUB&crc=[0-9A-F]{4}",
        static["payload"],
    )
    body, crc = static["payload"].rsplit("&crc=", 1)
    assert crc == crc16_hex(body)


def test_qr_host_from_env(client, monkeypatch):
    monkeypatch.setenv("NSPK_QR_HOST", "qr.example.test")
    assert make_qr(client)["payload"].startswith("https://qr.example.test/AD")


# ---------- meta ----------

def test_health_and_merchants(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    merchants = client.get("/api/merchants").json()
    assert len(merchants) == 15
    assert len({m["id"] for m in merchants}) == 15
    p = next(m for m in merchants if m["id"] == "m-pyaterochka")
    assert p == {"id": "m-pyaterochka", "name": "Пятёрочка", "legal_name": "ООО «Пятёрочка» (демо)",
                 "inn": "7700000001", "mcc": "5411", "city": "Москва"}
    assert all(re.fullmatch(r"[0-9]{10}", m["inn"]) and re.fullmatch(r"[0-9]{4}", m["mcc"]) for m in merchants)


def test_cashier_page(client):
    r = client.get("/")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert "Касса" in r.text and "Сформировать QR" in r.text
    assert "innerHTML" not in r.text
    assert not re.search(r"""(src|href)=["']https?://""", r.text)  # self-contained


# ---------- create / get ----------

def test_create_dynamic(client):
    qr = make_qr(client, purpose="  Заказ 1  ")
    assert qr["type"] == "dynamic" and qr["status"] == "active"
    assert qr["amount"] == 1500 and qr["currency"] == "RUB" and qr["purpose"] == "Заказ 1"
    assert qr["merchant"]["mcc"] == "5411" and qr["last_payment"] is None
    assert re.fullmatch(r"AD[A-Z0-9]{30}", qr["qrc_id"])
    assert qr["expires_at"] is not None
    assert client.get(f"/api/qr/{qr['qrc_id']}").json() == qr


def test_create_static(client):
    qr = make_qr(client, type="static", amount=None)
    assert qr["type"] == "static" and qr["amount"] is None and qr["expires_at"] is None
    assert qr["status"] == "active" and qr["purpose"] is None
    assert re.fullmatch(r"AS[A-Z0-9]{30}", qr["qrc_id"])


def test_ids_are_unique(client):
    ids = {make_qr(client)["qrc_id"] for _ in range(20)}
    assert len(ids) == 20


@pytest.mark.parametrize("body", [
    {"merchant_id": "m-ozon", "type": "dynamic"},
    {"merchant_id": "m-ozon", "type": "dynamic", "amount": None},
    {"merchant_id": "m-ozon", "type": "static", "amount": 100},
    {"merchant_id": "m-ozon", "type": "dynamic", "amount": 0},
    {"merchant_id": "m-ozon", "type": "dynamic", "amount": 0.001},
    {"merchant_id": "m-ozon", "type": "dynamic", "amount": 10.005},
    {"merchant_id": "m-ozon", "type": "dynamic", "amount": 1_000_000.01},
    {"merchant_id": "m-ozon", "type": "dynamic", "amount": -5},
    {"merchant_id": "m-ozon", "type": "other", "amount": 5},
    {"merchant_id": "m-ozon", "type": "dynamic", "amount": 5, "purpose": "x" * 141},
])
def test_create_validation(client, body):
    assert client.post("/api/qr", json=body).status_code == 422


def test_create_limits_ok(client):
    assert make_qr(client, amount=0.01)["amount"] == 0.01
    assert make_qr(client, amount=1_000_000)["amount"] == 1_000_000
    assert make_qr(client, purpose="я" * 140)["purpose"] == "я" * 140


def test_unknown_merchant_404(client):
    r = client.post("/api/qr", json={"merchant_id": "m-nope", "type": "static"})
    assert r.status_code == 404 and isinstance(r.json()["detail"], str)


def test_get_unknown_404(client):
    assert client.get("/api/qr/AD" + "0" * 30).status_code == 404
    assert client.get("/api/qr/garbage").status_code == 404
    assert client.get("/api/qr/AD" + "0" * 30 + "/image.svg").status_code == 404


def test_svg_image(client):
    qr = make_qr(client)
    r = client.get(f"/api/qr/{qr['qrc_id']}/image.svg")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("image/svg+xml")
    assert r.text.lstrip().startswith("<svg") and "</svg>" in r.text
    assert "#000" in r.text.lower() or "#000000" in r.text.lower()


# ---------- payments ----------

def test_pay_dynamic_ok_then_twice_409(client):
    qr = make_qr(client)
    r = pay(client, qr["qrc_id"], 1500)
    assert r.status_code == 201, r.text
    op = r.json()
    assert op["status"] == "accepted" and op["amount"] == 1500 and op["qrc_id"] == qr["qrc_id"]
    assert re.fullmatch(r"A[A-Z0-9]{31}", op["operation_id"])

    info = client.get(f"/api/qr/{qr['qrc_id']}").json()
    assert info["status"] == "paid"
    assert info["last_payment"] == {"operation_id": op["operation_id"], "amount": 1500,
                                    "payer_bank": PAYER, "paid_at": op["paid_at"]}

    again = pay(client, qr["qrc_id"], 1500)
    assert again.status_code == 409 and again.json()["detail"] == "QR-код уже оплачен"


def test_pay_expired_409(client, monkeypatch):
    from nspk_app import db

    qr = make_qr(client)
    real_now = db.utc_now
    monkeypatch.setattr(db, "utc_now", lambda: real_now() + timedelta(minutes=15, seconds=1))
    assert client.get(f"/api/qr/{qr['qrc_id']}").json()["status"] == "expired"
    r = pay(client, qr["qrc_id"], 1500)
    assert r.status_code == 409 and r.json()["detail"] == "Срок действия QR-кода истёк"


def test_still_active_just_before_expiry(client, monkeypatch):
    from nspk_app import db

    qr = make_qr(client)
    real_now = db.utc_now
    monkeypatch.setattr(db, "utc_now", lambda: real_now() + timedelta(minutes=14, seconds=50))
    assert pay(client, qr["qrc_id"], 1500).status_code == 201


def test_pay_amount_mismatch_422(client):
    qr = make_qr(client, amount=99.9)
    assert pay(client, qr["qrc_id"], 99.91).status_code == 422
    assert client.get(f"/api/qr/{qr['qrc_id']}").json()["status"] == "active"
    assert pay(client, qr["qrc_id"], 99.9).status_code == 201


@pytest.mark.parametrize("headers", [{}, {"X-Bank-Token": "wrong"}, {"X-Bank-Token": ""}])
def test_pay_wrong_token_401(client, headers):
    qr = make_qr(client)
    r = pay(client, qr["qrc_id"], 1500, headers=headers)
    assert r.status_code == 401
    assert client.get(f"/api/qr/{qr['qrc_id']}").json()["status"] == "active"


def test_pay_token_from_env(client, monkeypatch):
    monkeypatch.setenv("NSPK_BANK_TOKEN", "s3cret")
    qr = make_qr(client)
    assert pay(client, qr["qrc_id"], 1500).status_code == 401
    assert pay(client, qr["qrc_id"], 1500, headers={"X-Bank-Token": "s3cret"}).status_code == 201


def test_pay_unknown_qr_404(client):
    assert pay(client, "AD" + "0" * 30, 10).status_code == 404


def test_pay_validation_422(client):
    qr = make_qr(client)
    bad = [
        {"qrc_id": qr["qrc_id"], "amount": 1500, "payer_bank": "123"},
        {"qrc_id": "bad", "amount": 1500, "payer_bank": PAYER},
        {"qrc_id": qr["qrc_id"], "amount": 0, "payer_bank": PAYER},
    ]
    for body in bad:
        assert client.post("/api/payments", headers=TOKEN, json=body).status_code == 422


def test_static_reusable(client):
    qr = make_qr(client, type="static", amount=None)
    first = pay(client, qr["qrc_id"], 100).json()
    second = pay(client, qr["qrc_id"], 250.5)
    assert second.status_code == 201
    info = client.get(f"/api/qr/{qr['qrc_id']}").json()
    assert info["status"] == "active"
    assert info["last_payment"]["operation_id"] == second.json()["operation_id"] != first["operation_id"]
    assert info["last_payment"]["amount"] == 250.5


# ---------- idempotency (payer_bank, payer_ref) ----------

def pay_ref(client, qrc_id, amount, payer_ref):
    return client.post("/api/payments", headers=TOKEN,
                       json={"qrc_id": qrc_id, "amount": amount, "payer_bank": PAYER, "payer_ref": payer_ref})


def test_idempotent_repeat_returns_original(client):
    qr = make_qr(client)
    first = pay_ref(client, qr["qrc_id"], 1500, "ref-a")
    assert first.status_code == 201
    again = pay_ref(client, qr["qrc_id"], 1500, "ref-a")  # QR is already paid, but it's the same request
    assert again.status_code == 201 and again.json() == first.json()
    assert client.get(f"/api/qr/{qr['qrc_id']}").json()["last_payment"]["operation_id"] == \
        first.json()["operation_id"]

    other = pay_ref(client, qr["qrc_id"], 1500, "ref-b")  # a different payment attempt
    assert other.status_code == 409 and other.json()["detail"] == "QR-код уже оплачен"


def test_idempotent_repeat_static_does_not_pay_twice(client):
    qr = make_qr(client, type="static", amount=None)
    first = pay_ref(client, qr["qrc_id"], 100, "ref-s")
    assert pay_ref(client, qr["qrc_id"], 100, "ref-s").json() == first.json()
    second = pay_ref(client, qr["qrc_id"], 100, "ref-s2")
    assert second.status_code == 201 and second.json()["operation_id"] != first.json()["operation_id"]


def test_idempotent_repeat_after_expiry(client, monkeypatch):
    from nspk_app import db

    qr = make_qr(client)
    first = pay_ref(client, qr["qrc_id"], 1500, "ref-e")
    real_now = db.utc_now
    monkeypatch.setattr(db, "utc_now", lambda: real_now() + timedelta(minutes=20))
    assert pay_ref(client, qr["qrc_id"], 1500, "ref-e").json() == first.json()


def test_idempotency_key_conflict_409(client):
    qr = make_qr(client)
    other = make_qr(client, amount=1500)
    static = make_qr(client, type="static", amount=None)
    assert pay_ref(client, static["qrc_id"], 100, "ref-c").status_code == 201
    # same key, different amount / different QR -> conflict, nothing paid
    r = pay_ref(client, static["qrc_id"], 101, "ref-c")
    assert r.status_code == 409 and r.json()["detail"] == "Конфликт идемпотентного ключа"
    r = pay_ref(client, qr["qrc_id"], 1500, "ref-c")
    assert r.status_code == 409 and r.json()["detail"] == "Конфликт идемпотентного ключа"
    assert client.get(f"/api/qr/{qr['qrc_id']}").json()["status"] == "active"
    assert pay_ref(client, other["qrc_id"], 1500, "ref-d").status_code == 201


def test_idempotency_key_is_per_payer_bank(client):
    static = make_qr(client, type="static", amount=None)
    a = pay_ref(client, static["qrc_id"], 100, "same")
    b = client.post("/api/payments", headers=TOKEN, json={"qrc_id": static["qrc_id"], "amount": 100,
                                                          "payer_bank": "100000000005", "payer_ref": "same"})
    assert b.status_code == 201 and b.json()["operation_id"] != a.json()["operation_id"]


def test_rejected_payment_does_not_store_key(client):
    qr = make_qr(client, amount=50)
    assert pay_ref(client, qr["qrc_id"], 49, "ref-x").status_code == 422
    assert pay_ref(client, qr["qrc_id"], 50, "ref-x").status_code == 201


def test_payer_ref_validation(client):
    qr = make_qr(client)
    assert pay_ref(client, qr["qrc_id"], 1500, "").status_code == 422
    assert pay_ref(client, qr["qrc_id"], 1500, "x" * 65).status_code == 422
    r = client.post("/api/payments", headers=TOKEN, json={"qrc_id": qr["qrc_id"], "amount": 1500,
                                                         "payer_bank": PAYER})  # payer_ref optional
    assert r.status_code == 201


def test_concurrent_payments_of_one_dynamic_qr(client):
    qr = make_qr(client)
    barrier = threading.Barrier(2)
    results: list[int] = []

    def worker(ref: str) -> None:
        barrier.wait()
        results.append(pay_ref(client, qr["qrc_id"], 1500, ref).status_code)

    threads = [threading.Thread(target=worker, args=(f"ref-{i}",)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    assert sorted(results) == [201, 409]


def test_concurrent_direct_db_payments(client):
    """Two separate connections race through write_tx + pay: exactly one wins."""
    from nspk_app import db

    qr = make_qr(client)
    barrier = threading.Barrier(2)
    results: list[str] = []

    def worker(ref: str) -> None:
        conn = db.connect()
        try:
            barrier.wait()
            with db.write_tx(conn):
                db.pay(conn, qrc_id=qr["qrc_id"], amount=1500, payer_bank=PAYER, payer_ref=ref)
            results.append("ok")
        except db.QrConflict:
            results.append("conflict")
        finally:
            conn.close()

    threads = [threading.Thread(target=worker, args=(f"r{i}",)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    assert sorted(results) == ["conflict", "ok"]
