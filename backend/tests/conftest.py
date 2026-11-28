import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """App client on a fresh temporary DB (seeded on startup)."""
    monkeypatch.setenv("DB_PATH", str(tmp_path / "test.db"))
    from app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture()
def empty_client(client):
    """Client with all demo cards and transactions removed."""
    for card in client.get("/api/cards").json():
        assert client.delete(f"/api/cards/{card['id']}").status_code == 204
    return client


def card_payload(**overrides):
    data = {
        "name": "Test Card",
        "bank": "Test Bank",
        "last4": "1234",
        "payment_system": "visa",
        "color": "violet",
        "reward_type": "cashback",
        "base_rate": 1,
        "category_rates": [{"category": "groceries", "rate": 5}],
    }
    data.update(overrides)
    return data


@pytest.fixture()
def blank_client(client):
    """Client with no cards and no transactions at all (wiped directly in the DB)."""
    from app import db

    conn = db.connect()
    try:
        with db.write_tx(conn):
            db.wipe(conn)
    finally:
        conn.close()
    return client
