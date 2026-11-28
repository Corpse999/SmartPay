"""Demo data: 4 cards + ~8 transactions in the current month, rewards computed by the real recommender."""

import sqlite3
from datetime import datetime, timedelta
from typing import Optional

from app import db
from app.schemas import CardInput
from app.services.payments import make_payment

DEMO_CARDS: list[dict] = [
    {
        "name": "Кэшбэк Плюс", "bank": "Т-Банк", "last4": "4821", "payment_system": "mastercard",
        "color": "graphite", "reward_type": "cashback", "base_rate": 1,
        "category_rates": [{"category": "groceries", "rate": 5}, {"category": "marketplace", "rate": 2}],
    },
    {
        "name": "Гурман", "bank": "Альфа-Банк", "last4": "1937", "payment_system": "visa",
        "color": "sunset", "reward_type": "cashback", "base_rate": 0.5, "monthly_cap": 3000,
        "category_rates": [{"category": "cafe", "rate": 10}, {"category": "restaurants", "rate": 10}],
    },
    {
        "name": "Travel Miles", "bank": "ВТБ", "last4": "5502", "payment_system": "visa",
        "color": "ocean", "reward_type": "miles", "point_value": 1.0, "base_rate": 1.5,
        "category_rates": [{"category": "travel", "rate": 3}, {"category": "taxi", "rate": 3}],
    },
    {
        "name": "Мир Выгода", "bank": "Совкомбанк", "last4": "7714", "payment_system": "mir",
        "color": "emerald", "reward_type": "cashback", "base_rate": 0.5,
        "category_rates": [{"category": "pharmacy", "rate": 7}, {"category": "fuel", "rate": 5}],
    },
]

# (hours ago, merchant, category, amount, card index or None = best card)
DEMO_PAYMENTS: list[tuple[int, str, str, float, Optional[int]]] = [
    (10 * 24 + 4, "Пятёрочка", "groceries", 2350.0, None),
    (9 * 24 + 2, "Шоколадница", "cafe", 640.0, None),
    (7 * 24 + 6, "Яндекс Такси", "taxi", 520.0, None),
    (6 * 24 + 1, "Лукойл", "fuel", 3200.0, None),
    (4 * 24 + 5, "Ozon", "marketplace", 4890.0, 3),        # not optimal: card 1 gives 2%
    (3 * 24 + 3, "Аптека 36.6", "pharmacy", 1180.0, 0),    # not optimal: "Мир" card gives 7%
    (26, "Теремок", "restaurants", 1450.0, None),
    (3, "Перекрёсток", "groceries", 3120.0, None),
]


def _demo_times(now: datetime) -> list[datetime]:
    """Timestamps from DEMO_PAYMENTS, kept inside the current UTC month, ascending and <= now."""
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    result = []
    for i, (hours_ago, *_rest) in enumerate(DEMO_PAYMENTS):
        ts = max(now - timedelta(hours=hours_ago), month_start + timedelta(minutes=i))
        result.append(min(ts, now))
    return result


def seed(conn: sqlite3.Connection, now: Optional[datetime] = None) -> None:
    """Insert demo data. Call inside db.write_tx on an empty (or wiped) database."""
    now = now or db.utc_now()
    card_ids = []
    for i, raw in enumerate(DEMO_CARDS):
        created = db.iso(now - timedelta(days=60 - i))
        card_ids.append(db.create_card(conn, CardInput(**raw), created_at=created).id)

    for (_, merchant, category, amount, card_idx), ts in zip(DEMO_PAYMENTS, _demo_times(now)):
        make_payment(
            conn, amount=amount, category=category, merchant=merchant,
            card_id=None if card_idx is None else card_ids[card_idx], now=ts,
        )
    db.set_meta(conn, "seeded", db.iso(now))


def seed_if_needed(conn: sqlite3.Connection) -> bool:
    """Seed only on a brand-new database (not after the user deleted all their cards)."""
    with db.write_tx(conn):
        if db.get_meta(conn, "seeded") is not None:
            return False
        has_data = conn.execute(
            "SELECT EXISTS(SELECT 1 FROM cards) OR EXISTS(SELECT 1 FROM transactions)"
        ).fetchone()[0]
        if has_data:
            db.set_meta(conn, "seeded", "existing-data")
            return False
        seed(conn)
        return True


def reset(conn: sqlite3.Connection) -> None:
    with db.write_tx(conn):
        db.wipe(conn)
        seed(conn)
