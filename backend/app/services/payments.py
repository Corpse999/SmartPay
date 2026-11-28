"""Payment recording: ranks cards at the moment of purchase and stores a transaction snapshot."""

import sqlite3
from datetime import datetime
from typing import Optional

from app import db
from app.schemas import Recommendation, Transaction
from app.services.recommender import recommend


class PaymentError(Exception):
    status_code = 400


class NoActiveCards(PaymentError):
    status_code = 409


class CardNotFound(PaymentError):
    status_code = 404


class CardInactive(PaymentError):
    status_code = 422


def recommend_now(conn: sqlite3.Connection, amount: float, category: str,
                  now: Optional[datetime] = None) -> Recommendation:
    cards = db.list_cards(conn, active_only=True)
    return recommend(cards, amount, category, db.rewards_used_this_month(conn, now))


def make_payment(conn: sqlite3.Connection, *, amount: float, category: str, merchant: str,
                 card_id: Optional[int] = None,
                 now: Optional[datetime] = None,
                 channel: str = "manual",
                 mcc: Optional[str] = None) -> tuple[Transaction, Recommendation]:
    """Must be called inside db.write_tx so cap usage cannot change between ranking and insert.

    The returned recommendation reflects the state BEFORE this payment (what the user was offered).
    """
    now = now or db.utc_now()
    if card_id is not None:
        card = db.get_card(conn, card_id)
        if card is None:
            raise CardNotFound("Карта не найдена")
        if not card.is_active:
            raise CardInactive("Карта неактивна")

    rec = recommend_now(conn, amount, category, now)
    if rec.best is None:
        raise NoActiveCards("Нет активных карт")

    chosen = rec.best if card_id is None else next(o for o in rec.options if o.card.id == card_id)
    tx = db.insert_transaction(
        conn,
        card=chosen.card,
        merchant=merchant,
        category=category,
        amount=amount,
        reward=chosen.reward,
        best_reward=rec.best.reward,
        created_at=db.iso(now),
        channel=channel,
        mcc=mcc,
    )
    return tx, rec
