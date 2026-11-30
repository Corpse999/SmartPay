"""Demo NSPK — FastAPI application: merchant registry, terminal invoices, payments, cashier page.

Payment "by Bluetooth" is simulated: the bank's app discovers waiting invoices via GET /api/nearby.
"""

import hmac
import math
import os
import re
import sqlite3
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse

from nspk_app import db
from nspk_app.merchants import MERCHANTS
from nspk_app.schemas import INVOICE_ID_PATTERN, Invoice, InvoiceCreate, Merchant, PaymentCreate, PaymentOut, StatusOut

STATIC_DIR = Path(__file__).resolve().parent / "static"
DEFAULT_BANK_TOKEN = "demo-bank-token"
_INVOICE_ID_RE = re.compile(INVOICE_ID_PATTERN)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    conn = db.connect()
    try:
        db.init_db(conn)
    finally:
        conn.close()
    yield


app = FastAPI(title="Demo NSPK", version="2.0.0", lifespan=lifespan)


def _json_safe(value: Any) -> Any:
    """NaN/Infinity are not valid JSON: echo them back as strings instead of failing with 500."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    return value


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    # Same shape as FastAPI's default handler; the default one crashes on a non-finite `input`.
    return JSONResponse(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        content={"detail": _json_safe(jsonable_encoder(exc.errors()))})


def require_bank_token(token: Optional[str] = Header(default=None, alias="X-Bank-Token")) -> None:
    """Shared secret between the bank and NSPK (env NSPK_BANK_TOKEN)."""
    expected = os.environ.get("NSPK_BANK_TOKEN") or DEFAULT_BANK_TOKEN
    if token is None or not hmac.compare_digest(token.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Неверный токен банка")


def valid_invoice_id(invoice_id: str) -> str:
    """Path parameter guard: a malformed id cannot exist, so it is reported as not found."""
    if not _INVOICE_ID_RE.fullmatch(invoice_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, db.INVOICE_NOT_FOUND)
    return invoice_id


def _http(exc: db.NspkError) -> HTTPException:
    return HTTPException(exc.status_code, str(exc))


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


@app.post("/api/invoices", response_model=Invoice, status_code=status.HTTP_201_CREATED)
def create_invoice(data: InvoiceCreate, conn: sqlite3.Connection = Depends(db.get_conn)) -> Invoice:
    try:
        with db.write_tx(conn):
            return db.create_invoice(conn, data)
    except db.NspkError as exc:
        raise _http(exc) from exc


@app.get("/api/invoices/{invoice_id}", response_model=Invoice)
def get_invoice(invoice_id: str = Depends(valid_invoice_id),
                conn: sqlite3.Connection = Depends(db.get_conn)) -> Invoice:
    invoice = db.get_invoice(conn, invoice_id)
    if invoice is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, db.INVOICE_NOT_FOUND)
    return invoice


@app.post("/api/invoices/{invoice_id}/cancel", response_model=Invoice)
def cancel_invoice(invoice_id: str = Depends(valid_invoice_id),
                   conn: sqlite3.Connection = Depends(db.get_conn)) -> Invoice:
    try:
        with db.write_tx(conn):
            return db.cancel_invoice(conn, invoice_id)
    except db.NspkError as exc:
        raise _http(exc) from exc


@app.get("/api/nearby", response_model=list[Invoice], dependencies=[Depends(require_bank_token)])
def nearby(conn: sqlite3.Connection = Depends(db.get_conn)) -> list[Invoice]:
    return db.nearby_invoices(conn)


@app.post("/api/payments", response_model=PaymentOut, status_code=status.HTTP_201_CREATED,
          dependencies=[Depends(require_bank_token)])
def create_payment(data: PaymentCreate, conn: sqlite3.Connection = Depends(db.get_conn)) -> PaymentOut:
    try:
        with db.write_tx(conn):
            return db.pay(conn, invoice_id=data.invoice_id, amount=data.amount,
                          payer_bank=data.payer_bank, payer_ref=data.payer_ref)
    except db.NspkError as exc:
        raise _http(exc) from exc
