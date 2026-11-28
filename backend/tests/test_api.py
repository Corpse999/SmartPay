from datetime import datetime, timezone

from tests.conftest import card_payload


# ---------- meta ----------

def test_health_categories_merchants(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    cats = client.get("/api/categories").json()
    assert len(cats) == 15 and cats[0] == {"id": "groceries", "name": "Супермаркеты", "icon": "🛒"}
    merchants = client.get("/api/merchants").json()
    assert len(merchants) >= 20
    ids = {c["id"] for c in cats}
    assert all(m["category"] in ids for m in merchants)


def test_startup_seed(client):
    cards = client.get("/api/cards").json()
    assert len(cards) == 4
    assert len({c["color"] for c in cards}) == 4
    assert [c["id"] for c in cards] == sorted(c["id"] for c in cards)
    txs = client.get("/api/transactions").json()
    assert len(txs) == 8
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    assert all(t["created_at"].startswith(month) for t in txs)


# ---------- cards CRUD ----------

def test_card_crud(client):
    r = client.post("/api/cards", json=card_payload(name="  Новая  "))
    assert r.status_code == 201
    card = r.json()
    assert card["name"] == "Новая"
    assert card["is_active"] is True and card["point_value"] == 1.0 and card["monthly_cap"] is None
    assert card["created_at"].endswith("+00:00")

    assert client.get(f"/api/cards/{card['id']}").json() == card

    upd = card_payload(name="Updated", reward_type="miles", point_value=1.5, monthly_cap=500,
                       is_active=False, category_rates=[])
    r = client.put(f"/api/cards/{card['id']}", json=upd)
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "Updated" and body["point_value"] == 1.5 and body["monthly_cap"] == 500
    assert body["is_active"] is False and body["category_rates"] == []
    assert body["created_at"] == card["created_at"]

    assert client.delete(f"/api/cards/{card['id']}").status_code == 204
    assert client.get(f"/api/cards/{card['id']}").status_code == 404


def test_card_404s(client):
    assert client.get("/api/cards/9999").status_code == 404
    assert client.put("/api/cards/9999", json=card_payload()).status_code == 404
    r = client.delete("/api/cards/9999")
    assert r.status_code == 404 and isinstance(r.json()["detail"], str)


def test_cashback_forces_point_value(client):
    r = client.post("/api/cards", json=card_payload(point_value=3))
    assert r.status_code == 201 and r.json()["point_value"] == 1.0


def test_card_validation_422(client):
    bad = [
        {"name": ""},
        {"name": "x" * 41},
        {"bank": "   "},
        {"last4": "123"},
        {"last4": "12a4"},
        {"last4": "١٢٣٤"},  # non-ASCII digits
        {"payment_system": "amex"},
        {"color": "pink"},
        {"reward_type": "bonus"},
        {"base_rate": -1},
        {"base_rate": 101},
        {"point_value": 0, "reward_type": "points"},
        {"point_value": 101, "reward_type": "points"},
        {"monthly_cap": 0},
        {"category_rates": [{"category": "unknown", "rate": 5}]},
        {"category_rates": [{"category": "cafe", "rate": 0}]},
        {"category_rates": [{"category": "cafe", "rate": 100.5}]},
        {"category_rates": [{"category": "cafe", "rate": 5}, {"category": "cafe", "rate": 6}]},
    ]
    for override in bad:
        r = client.post("/api/cards", json=card_payload(**override))
        assert r.status_code == 422, override
    payload = card_payload()
    del payload["last4"]
    assert client.post("/api/cards", json=payload).status_code == 422


# ---------- recommend ----------

def test_recommend(client):
    r = client.post("/api/recommend", json={"amount": 1000, "category": "groceries"})
    assert r.status_code == 200
    rec = r.json()
    assert rec["amount"] == 1000 and rec["category"] == "groceries"
    assert rec["best"]["card"]["name"] == "Кэшбэк Плюс"
    assert rec["best"]["reward"] == 50.0 and rec["best"]["is_category_rate"] is True
    rewards = [o["reward"] for o in rec["options"]]
    assert rewards == sorted(rewards, reverse=True) and len(rewards) == 4
    assert rec["extra_vs_worst"] == round(rewards[0] - rewards[-1], 2)


def test_recommend_uses_cap_usage(client):
    # Seed spent 64 + 145 = 209 on the capped "Гурман" card (cap 3000).
    rec = client.post("/api/recommend", json={"amount": 100000, "category": "cafe"}).json()
    gurman = next(o for o in rec["options"] if o["card"]["name"] == "Гурман")
    assert gurman["cap_remaining"] == 2791.0
    assert gurman["reward_uncapped"] == 10000.0 and gurman["reward"] == 2791.0 and gurman["capped"]


def test_recommend_validation(client):
    for body in [
        {"amount": 100, "category": "nope"},
        {"amount": 0, "category": "cafe"},
        {"amount": -5, "category": "cafe"},
        {"amount": 10_000_001, "category": "cafe"},
        {"category": "cafe"},
    ]:
        assert client.post("/api/recommend", json=body).status_code == 422, body


def test_recommend_no_cards(empty_client):
    rec = empty_client.post("/api/recommend", json={"amount": 100, "category": "cafe"}).json()
    assert rec["best"] is None and rec["options"] == [] and rec["extra_vs_worst"] == 0


# ---------- payments ----------

def test_payment_best_card(client):
    r = client.post("/api/payments", json={"amount": 2000, "category": "fuel", "merchant": "Лукойл"})
    assert r.status_code == 201
    body = r.json()
    tx, rec = body["transaction"], body["recommendation"]
    assert tx["card_id"] == rec["best"]["card"]["id"]
    assert tx["card_name"] == "Мир Выгода" and tx["card_last4"] == "7714"
    assert tx["reward"] == 100.0 == tx["best_reward"] and tx["was_optimal"] is True
    assert client.get("/api/transactions?limit=1").json()[0] == tx


def test_payment_with_card_id(client):
    cards = {c["name"]: c for c in client.get("/api/cards").json()}
    card = cards["Кэшбэк Плюс"]
    r = client.post("/api/payments", json={"amount": 1000, "category": "fuel", "merchant": "Лукойл",
                                           "card_id": card["id"]})
    assert r.status_code == 201
    tx = r.json()["transaction"]
    assert tx["card_id"] == card["id"] and tx["reward"] == 10.0 and tx["best_reward"] == 50.0
    assert tx["was_optimal"] is False


def test_payment_errors(client):
    base = {"amount": 100, "category": "cafe", "merchant": "Шоколадница"}
    assert client.post("/api/payments", json={**base, "card_id": 9999}).status_code == 404
    assert client.post("/api/payments", json={**base, "merchant": ""}).status_code == 422
    assert client.post("/api/payments", json={**base, "merchant": "m" * 61}).status_code == 422
    assert client.post("/api/payments", json={**base, "category": "x"}).status_code == 422

    card = client.post("/api/cards", json=card_payload(is_active=False)).json()
    r = client.post("/api/payments", json={**base, "card_id": card["id"]})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)


def test_payment_no_active_cards_409(empty_client):
    empty_client.post("/api/cards", json=card_payload(is_active=False))
    r = empty_client.post("/api/payments", json={"amount": 100, "category": "cafe", "merchant": "X"})
    assert r.status_code == 409


def test_cap_consumed_by_payments(empty_client):
    c = empty_client
    card = c.post("/api/cards", json=card_payload(category_rates=[{"category": "cafe", "rate": 10}],
                                                  monthly_cap=100)).json()
    first = c.post("/api/payments", json={"amount": 800, "category": "cafe", "merchant": "A"}).json()
    assert first["transaction"]["reward"] == 80.0
    second = c.post("/api/payments", json={"amount": 800, "category": "cafe", "merchant": "A"}).json()
    assert second["recommendation"]["best"]["cap_remaining"] == 20.0
    assert second["transaction"]["reward"] == 20.0
    third = c.post("/api/payments", json={"amount": 800, "category": "cafe", "merchant": "A",
                                          "card_id": card["id"]}).json()
    assert third["transaction"]["reward"] == 0.0


def test_delete_card_keeps_transaction_snapshot(client):
    txs = client.get("/api/transactions?limit=200").json()
    victim = txs[0]
    assert client.delete(f"/api/cards/{victim['card_id']}").status_code == 204
    after = {t["id"]: t for t in client.get("/api/transactions?limit=200").json()}
    kept = after[victim["id"]]
    assert kept["card_id"] is None
    assert kept["card_name"] == victim["card_name"] and kept["card_last4"] == victim["card_last4"]
    assert kept["reward"] == victim["reward"]
    stats = client.get("/api/stats").json()
    assert any(s["card_id"] is None and s["card_name"] == victim["card_name"] for s in stats["by_card"])


def test_transactions_limit(client):
    assert len(client.get("/api/transactions?limit=3").json()) == 3
    assert client.get("/api/transactions?limit=0").status_code == 422
    assert client.get("/api/transactions?limit=201").status_code == 422
    txs = client.get("/api/transactions").json()
    keys = [(t["created_at"], t["id"]) for t in txs]
    assert keys == sorted(keys, reverse=True)


# ---------- stats ----------

def test_stats_math(client):
    stats = client.get("/api/stats").json()
    txs = client.get("/api/transactions?limit=200").json()
    assert stats["month_spent"] == 17350.0
    assert stats["month_reward"] == 694.35
    assert stats["month_missed"] == 144.15
    assert stats["optimal_share"] == 0.75
    assert stats["month_spent"] == round(sum(t["amount"] for t in txs), 2)
    assert round(sum(s["spent"] for s in stats["by_card"]), 2) == stats["month_spent"]
    assert round(sum(s["reward"] for s in stats["by_category"]), 2) == stats["month_reward"]
    groceries = next(s for s in stats["by_category"] if s["category"] == "groceries")
    assert groceries == {"category": "groceries", "spent": 5470.0, "reward": 273.5}


def test_stats_empty(blank_client):
    stats = blank_client.get("/api/stats").json()
    assert stats == {"month_spent": 0, "month_reward": 0, "month_missed": 0, "optimal_share": 1.0,
                     "by_card": [], "by_category": []}


# ---------- demo reset ----------

def test_demo_reset(empty_client):
    c = empty_client
    assert c.get("/api/cards").json() == []
    assert c.post("/api/demo/reset", headers={"X-Confirm-Reset": "yes"}).json() == {"status": "ok"}
    cards = c.get("/api/cards").json()
    assert len(cards) == 4 and cards[0]["id"] == 1
    assert len(c.get("/api/transactions").json()) == 8
    assert c.get("/api/stats").json()["month_reward"] == 694.35


def test_no_reseed_after_user_deletes_everything(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "t.db"))
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        for card in c.get("/api/cards").json():
            c.delete(f"/api/cards/{card['id']}")
    with TestClient(app) as c:
        assert c.get("/api/cards").json() == []


def test_cors_preflight(client):
    r = client.options("/api/cards", headers={"Origin": "http://localhost:3000",
                                              "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:3000"


# ---------- review fixes ----------

def test_demo_reset_requires_confirm_header(client):
    assert client.post("/api/demo/reset").status_code == 400
    assert client.post("/api/demo/reset", headers={"X-Confirm-Reset": "no"}).status_code == 400


def test_sub_kopeck_amount_rejected(client):
    r = client.post("/api/recommend", json={"amount": 0.004, "category": "groceries"})
    assert r.status_code == 422
    assert client.post("/api/recommend", json={"amount": 0.01, "category": "groceries"}).status_code == 200


def test_stats_renamed_card_is_single_row(client):
    card = client.get("/api/cards").json()[0]
    before = {c["card_id"]: c for c in client.get("/api/stats").json()["by_card"]}
    client.post("/api/payments", json={"amount": 100, "category": "other", "merchant": "X", "card_id": card["id"]})
    payload = {k: v for k, v in card.items() if k not in ("id", "created_at")}
    payload["name"] = "Переименована"
    assert client.put(f"/api/cards/{card['id']}", json=payload).status_code == 200
    client.post("/api/payments", json={"amount": 100, "category": "other", "merchant": "X", "card_id": card["id"]})
    rows = [c for c in client.get("/api/stats").json()["by_card"] if c["card_id"] == card["id"]]
    assert len(rows) == 1
    assert rows[0]["card_name"] == "Переименована"
    assert rows[0]["spent"] == round(before.get(card["id"], {"spent": 0})["spent"] + 200, 2)
