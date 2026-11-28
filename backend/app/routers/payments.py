import sqlite3
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app import db
from app.money import money
from app.schemas import (
    CardStat, CategoryStat, PaymentRequest, PaymentResponse, Recommendation, RecommendRequest,
    Stats, Transaction,
)
from app.services.payments import PaymentError, make_payment, recommend_now

router = APIRouter(prefix="/api", tags=["payments"])


@router.post("/recommend", response_model=Recommendation)
def recommend(req: RecommendRequest, conn: sqlite3.Connection = Depends(db.get_conn)) -> Recommendation:
    return recommend_now(conn, req.amount, req.category)


@router.post("/payments", response_model=PaymentResponse, status_code=status.HTTP_201_CREATED)
def create_payment(req: PaymentRequest, conn: sqlite3.Connection = Depends(db.get_conn)) -> PaymentResponse:
    try:
        with db.write_tx(conn):
            tx, rec = make_payment(
                conn, amount=req.amount, category=req.category, merchant=req.merchant,
                card_id=req.card_id,
            )
    except PaymentError as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc
    return PaymentResponse(transaction=tx, recommendation=rec)


@router.get("/transactions", response_model=list[Transaction])
def transactions(limit: int = Query(50, ge=1, le=200),
                 conn: sqlite3.Connection = Depends(db.get_conn)) -> list[Transaction]:
    return db.list_transactions(conn, limit)


@router.get("/stats", response_model=Stats)
def stats(conn: sqlite3.Connection = Depends(db.get_conn)) -> Stats:
    txs = db.month_transactions(conn)
    # Existing cards are grouped by id (a renamed card stays one row, with its latest name);
    # deleted cards (card_id NULL) are grouped by their snapshot name.
    by_card: dict[tuple, list[float]] = defaultdict(lambda: [0.0, 0.0])
    card_names: dict[tuple, str] = {}
    by_category: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for tx in txs:  # ordered by id, so the last name seen is the latest
        card_key = ("id", tx.card_id) if tx.card_id is not None else ("name", tx.card_name)
        card_names[card_key] = tx.card_name
        for bucket in (by_card[card_key], by_category[tx.category]):
            bucket[0] += tx.amount
            bucket[1] += tx.reward

    return Stats(
        month_spent=money(sum(t.amount for t in txs)),
        month_reward=money(sum(t.reward for t in txs)),
        month_missed=money(sum(max(0.0, t.best_reward - t.reward) for t in txs)),
        optimal_share=round(sum(t.was_optimal for t in txs) / len(txs), 4) if txs else 1.0,
        by_card=sorted(
            (CardStat(card_id=key[1] if key[0] == "id" else None, card_name=card_names[key],
                      spent=money(s), reward=money(r))
             for key, (s, r) in by_card.items()),
            key=lambda c: (-c.spent, c.card_name),
        ),
        by_category=sorted(
            (CategoryStat(category=cat, spent=money(s), reward=money(r))
             for cat, (s, r) in by_category.items()),
            key=lambda c: (-c.spent, c.category),
        ),
    )
