"""Payment by Bluetooth (demo): find invoices of terminals "nearby" and pay them through the demo NSPK.

Bluetooth is simulated by polling NSPK (docs/BLE_PAY.md, section 2).
"""

import logging
import secrets
import sqlite3
import time

from fastapi import APIRouter, Depends, HTTPException, status

from app import db
from app.mcc import category_for_mcc
from app.schemas import BleMerchant, BlePayRequest, NearbyInvoice, PaymentResponse
from app.services.payments import PaymentError, make_payment, recommend_now
from app.terminal import (
    NspkInvoice, NspkPayment, TerminalClient, TerminalError, TerminalUncertain, ensure_waiting,
    get_terminal_client,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/ble", tags=["ble-pay"])

# Pauses before repeating a payment whose outcome is unknown (len = number of retries).
# Short on purpose: the bank's write lock is held while we wait. Tests set it to (0, 0).
PAY_RETRY_BACKOFF_S: tuple[float, ...] = (0.2, 0.5)
DB_BUSY = "Сервис временно занят, повторите попытку"


def _merchant(invoice: NspkInvoice) -> BleMerchant:
    m = invoice.merchant
    return BleMerchant(name=m.name, legal_name=m.legal_name, inn=m.inn, mcc=m.mcc, city=m.city,
                       address=m.address, terminal_id=m.terminal_id)


@router.get("/nearby", response_model=list[NearbyInvoice])
def nearby(conn: sqlite3.Connection = Depends(db.get_conn),
           terminal: TerminalClient = Depends(get_terminal_client)) -> list[NearbyInvoice]:
    """Waiting invoices "nearby" with the cashback category and card ranking for each.

    Malformed / non-waiting items from NSPK are dropped (see TerminalClient.list_nearby); a failed
    or non-list NSPK response is 502.
    """
    try:
        invoices = terminal.list_nearby()
    except TerminalError as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc

    result = []
    for invoice in invoices:
        category = category_for_mcc(invoice.merchant.mcc)
        result.append(NearbyInvoice(
            invoice_id=invoice.invoice_id,
            merchant=_merchant(invoice),
            category=category,
            amount=invoice.amount,
            purpose=invoice.purpose,
            order_number=invoice.order_number,
            created_at=invoice.created_at,
            expires_at=invoice.expires_at,
            recommendation=recommend_now(conn, invoice.amount, category),
        ))
    return result


def _pay_with_retry(terminal: TerminalClient, invoice_id: str, amount: float,
                    payer_ref: str) -> NspkPayment:
    """Repeat an ambiguous attempt with the SAME payer_ref (idempotency key), so NSPK returns the
    original operation instead of paying twice. Definite rejections are raised immediately."""
    for pause in (*PAY_RETRY_BACKOFF_S, None):
        try:
            return terminal.pay(invoice_id, amount, payer_ref=payer_ref)
        except TerminalUncertain:
            if pause is None:
                raise
            time.sleep(pause)
    raise AssertionError("unreachable")


def _is_db_busy(exc: sqlite3.OperationalError) -> bool:
    text = str(exc).lower()
    return "locked" in text or "busy" in text


@router.post("/pay", response_model=PaymentResponse, status_code=status.HTTP_201_CREATED)
def pay(req: BlePayRequest, conn: sqlite3.Connection = Depends(db.get_conn),
        terminal: TerminalClient = Depends(get_terminal_client)) -> PaymentResponse:
    """Fetch the invoice first (no DB lock held), then inside one write transaction: rank cards, insert
    the transaction, pay at NSPK (idempotent, retried on an unknown outcome), store operation_id,
    COMMIT. Any definite failure rolls the local transaction back, so nothing is recorded unpaid.

    Residual risk: if every attempt has an unknown outcome, or COMMIT fails after NSPK accepted the
    payment, the transaction is rolled back while NSPK may have the payment; `payer_ref` is logged so
    the operation can be reconciled.
    """
    payer_ref = secrets.token_hex(16)
    try:
        invoice = terminal.get_invoice(req.invoice_id)
        ensure_waiting(invoice)

        with db.write_tx(conn):
            tx, rec = make_payment(
                conn, amount=invoice.amount, category=category_for_mcc(invoice.merchant.mcc),
                merchant=invoice.merchant.name, card_id=req.card_id,
                channel="ble", mcc=invoice.merchant.mcc,
            )
            operation = _pay_with_retry(terminal, invoice.invoice_id, tx.amount, payer_ref)
            tx = db.set_operation_id(conn, tx.id, operation.operation_id)
    except TerminalUncertain as exc:
        logger.warning("BLE payment outcome unknown, invoice_id=%s payer_ref=%s", req.invoice_id, payer_ref)
        raise HTTPException(exc.status_code, str(exc)) from exc
    except (TerminalError, PaymentError) as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc
    except sqlite3.OperationalError as exc:
        if not _is_db_busy(exc):
            raise
        logger.warning("BLE payment: database busy, invoice_id=%s payer_ref=%s", req.invoice_id, payer_ref)
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, DB_BUSY) from exc
    return PaymentResponse(transaction=tx, recommendation=rec)
