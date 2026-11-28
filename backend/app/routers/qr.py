"""Payments by SBP QR code: resolve a scanned link and pay it through the demo NSPK (docs/SBP_QR.md)."""

import logging
import secrets
import sqlite3
import time

from fastapi import APIRouter, Depends, HTTPException, status

from app import db
from app.mcc import category_for_mcc
from app.schemas import PaymentResponse, QrMerchant, QrPayRequest, QrResolve, QrResolveRequest
from app.sbp import (
    AmountRequired, NspkClient, NspkPayment, NspkQr, NspkUncertain, QrError, ensure_active,
    ensure_matches, get_nspk_client, parse_payload,
)
from app.services.payments import PaymentError, make_payment, recommend_now

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/qr", tags=["sbp-qr"])

# Pauses before repeating a payment whose outcome is unknown (len = number of retries).
# Short on purpose: the bank's write lock is held while we wait. Tests set it to (0, 0).
PAY_RETRY_BACKOFF_S: tuple[float, ...] = (0.2, 0.5)
DB_BUSY = "Сервис временно занят, повторите попытку"


def _merchant(info: NspkQr) -> QrMerchant:
    m = info.merchant
    return QrMerchant(name=m.name, legal_name=m.legal_name, inn=m.inn, mcc=m.mcc, city=m.city)


@router.post("/resolve", response_model=QrResolve)
def resolve(req: QrResolveRequest, conn: sqlite3.Connection = Depends(db.get_conn),
            nspk: NspkClient = Depends(get_nspk_client)) -> QrResolve:
    try:
        parsed = parse_payload(req.payload)
        info = nspk.get_qr(parsed.qrc_id)
        ensure_matches(parsed, info)
        ensure_active(info)
    except QrError as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc

    category = category_for_mcc(info.merchant.mcc)
    recommendation = recommend_now(conn, info.amount, category) if info.amount is not None else None
    return QrResolve(
        qrc_id=info.qrc_id,
        qr_type=info.type,
        merchant=_merchant(info),
        category=category,
        amount=info.amount,
        purpose=info.purpose,
        recommendation=recommendation,
    )


def _pay_with_retry(nspk: NspkClient, qrc_id: str, amount: float, payer_ref: str) -> NspkPayment:
    """Repeat an ambiguous attempt with the SAME payer_ref (idempotency key), so NSPK returns the
    original operation instead of paying twice. Definite rejections are raised immediately."""
    for pause in (*PAY_RETRY_BACKOFF_S, None):
        try:
            return nspk.pay(qrc_id, amount, payer_ref=payer_ref)
        except NspkUncertain:
            if pause is None:
                raise
            time.sleep(pause)
    raise AssertionError("unreachable")


def _is_db_busy(exc: sqlite3.OperationalError) -> bool:
    text = str(exc).lower()
    return "locked" in text or "busy" in text


@router.post("/pay", response_model=PaymentResponse, status_code=status.HTTP_201_CREATED)
def pay(req: QrPayRequest, conn: sqlite3.Connection = Depends(db.get_conn),
        nspk: NspkClient = Depends(get_nspk_client)) -> PaymentResponse:
    """Resolve the QR first (no DB lock held), then inside one write transaction: rank cards, insert the
    transaction, pay at NSPK (idempotent, retried on an unknown outcome), store operation_id, COMMIT.
    Any definite failure rolls the local transaction back, so nothing is recorded unpaid.

    Residual risk (documented in docs/SBP_QR.md): if every attempt has an unknown outcome, or COMMIT
    fails after NSPK accepted the payment, the transaction is rolled back while NSPK may have the
    payment; `payer_ref` is logged so the operation can be reconciled.
    """
    payer_ref = secrets.token_hex(16)
    try:
        info = nspk.get_qr(req.qrc_id)
        ensure_active(info)
        amount = info.amount if info.type == "dynamic" else req.amount
        if amount is None:
            raise AmountRequired()

        with db.write_tx(conn):
            tx, rec = make_payment(
                conn, amount=amount, category=category_for_mcc(info.merchant.mcc),
                merchant=info.merchant.name, card_id=req.card_id,
                channel="sbp_qr", mcc=info.merchant.mcc,
            )
            operation = _pay_with_retry(nspk, info.qrc_id, tx.amount, payer_ref)
            tx = db.set_operation_id(conn, tx.id, operation.operation_id)
    except NspkUncertain as exc:
        logger.warning("SBP payment outcome unknown, qrc_id=%s payer_ref=%s", req.qrc_id, payer_ref)
        raise HTTPException(exc.status_code, str(exc)) from exc
    except (QrError, PaymentError) as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc
    except sqlite3.OperationalError as exc:
        if not _is_db_busy(exc):
            raise
        logger.warning("SBP payment: database busy, qrc_id=%s payer_ref=%s", req.qrc_id, payer_ref)
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, DB_BUSY) from exc
    return PaymentResponse(transaction=tx, recommendation=rec)
