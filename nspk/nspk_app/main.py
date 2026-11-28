"""Demo NSPK (СБП) — FastAPI application: merchant registry, QR issuing, payments, cashier page."""

import hmac
import os
import sqlite3
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Response, status
from fastapi.responses import HTMLResponse

from nspk_app import db, qr
from nspk_app.merchants import MERCHANTS
from nspk_app.schemas import Merchant, PaymentCreate, PaymentOut, QrCreate, QrInfo, StatusOut

STATIC_DIR = Path(__file__).resolve().parent / "static"
DEFAULT_BANK_TOKEN = "demo-bank-token"
QR_NOT_FOUND = "QR-код не найден"


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    conn = db.connect()
    try:
        db.init_db(conn)
    finally:
        conn.close()
    yield


app = FastAPI(title="Demo NSPK (СБП)", version="1.0.0", lifespan=lifespan)


def require_bank_token(token: Optional[str] = Header(default=None, alias="X-Bank-Token")) -> None:
    """Shared secret between the bank and NSPK (env NSPK_BANK_TOKEN)."""
    expected = os.environ.get("NSPK_BANK_TOKEN") or DEFAULT_BANK_TOKEN
    if token is None or not hmac.compare_digest(token.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Неверный токен банка")


@app.get("/", response_class=HTMLResponse, include_in_schema=False)
def cashier() -> HTMLResponse:
    html = (STATIC_DIR / "cashier.html").read_text(encoding="utf-8")
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


@app.get("/api/health", response_model=StatusOut)
def health() -> StatusOut:
    return StatusOut(status="ok")


@app.get("/api/merchants", response_model=list[Merchant])
def merchants() -> list[Merchant]:
    return MERCHANTS


@app.post("/api/qr", response_model=QrInfo, status_code=status.HTTP_201_CREATED)
def create_qr(data: QrCreate, conn: sqlite3.Connection = Depends(db.get_conn)) -> QrInfo:
    try:
        with db.write_tx(conn):
            return db.create_qr(conn, data)
    except db.NspkError as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc


@app.get("/api/qr/{qrc_id}", response_model=QrInfo)
def get_qr(qrc_id: str, conn: sqlite3.Connection = Depends(db.get_conn)) -> QrInfo:
    info = db.get_qr(conn, qrc_id)
    if info is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, QR_NOT_FOUND)
    return info


@app.get("/api/qr/{qrc_id}/image.svg", response_class=Response)
def qr_image(qrc_id: str, conn: sqlite3.Connection = Depends(db.get_conn)) -> Response:
    payload = db.get_payload(conn, qrc_id)
    if payload is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, QR_NOT_FOUND)
    return Response(qr.render_svg(payload), media_type="image/svg+xml",
                    headers={"Cache-Control": "private, max-age=86400"})


@app.post("/api/payments", response_model=PaymentOut, status_code=status.HTTP_201_CREATED,
          dependencies=[Depends(require_bank_token)])
def create_payment(data: PaymentCreate, conn: sqlite3.Connection = Depends(db.get_conn)) -> PaymentOut:
    try:
        with db.write_tx(conn):
            return db.pay(conn, qrc_id=data.qrc_id, amount=data.amount,
                          payer_bank=data.payer_bank, payer_ref=data.payer_ref)
    except db.NspkError as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc
