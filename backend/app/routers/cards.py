import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Response, status

from app import db
from app.schemas import Card, CardInput

router = APIRouter(prefix="/api/cards", tags=["cards"])

NOT_FOUND = "Карта не найдена"


@router.get("", response_model=list[Card])
def list_cards(conn: sqlite3.Connection = Depends(db.get_conn)) -> list[Card]:
    return db.list_cards(conn)


@router.post("", response_model=Card, status_code=status.HTTP_201_CREATED)
def create_card(data: CardInput, conn: sqlite3.Connection = Depends(db.get_conn)) -> Card:
    with db.write_tx(conn):
        return db.create_card(conn, data)


@router.get("/{card_id}", response_model=Card)
def get_card(card_id: int, conn: sqlite3.Connection = Depends(db.get_conn)) -> Card:
    card = db.get_card(conn, card_id)
    if card is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    return card


@router.put("/{card_id}", response_model=Card)
def update_card(card_id: int, data: CardInput, conn: sqlite3.Connection = Depends(db.get_conn)) -> Card:
    with db.write_tx(conn):
        card = db.update_card(conn, card_id, data)
    if card is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    return card


@router.delete("/{card_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_card(card_id: int, conn: sqlite3.Connection = Depends(db.get_conn)) -> Response:
    with db.write_tx(conn):
        deleted = db.delete_card(conn, card_id)
    if not deleted:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
