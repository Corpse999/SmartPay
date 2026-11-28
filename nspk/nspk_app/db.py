"""NSPK SQLite storage: QR codes and payments (stdlib sqlite3, parameterized SQL only)."""

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from nspk_app import qr
from nspk_app.merchants import MERCHANT_BANK, get_merchant
from nspk_app.schemas import LastPayment, PaymentOut, QrCreate, QrInfo

NSPK_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = NSPK_DIR / "data" / "nspk.db"
DYNAMIC_TTL = timedelta(minutes=15)

SCHEMA = """
CREATE TABLE IF NOT EXISTS qr_codes (
    qrc_id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('static', 'dynamic')),
    merchant_id TEXT NOT NULL,
    amount_kopecks INTEGER,
    purpose TEXT,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT,
    paid_at TEXT
);
CREATE TABLE IF NOT EXISTS payments (
    operation_id TEXT PRIMARY KEY,
    qrc_id TEXT NOT NULL REFERENCES qr_codes(qrc_id),
    amount_kopecks INTEGER NOT NULL,
    payer_bank TEXT NOT NULL,
    payer_ref TEXT,
    paid_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_payments_qrc_id ON payments(qrc_id, paid_at);
-- Idempotency keys: (payer_bank, payer_ref) -> the payment it created. A separate table (not a UNIQUE
-- index on payments) so databases with legacy duplicate payer_ref values still start.
CREATE TABLE IF NOT EXISTS payment_keys (
    payer_bank TEXT NOT NULL,
    payer_ref TEXT NOT NULL,
    operation_id TEXT NOT NULL REFERENCES payments(operation_id),
    PRIMARY KEY (payer_bank, payer_ref)
);
"""

ALREADY_PAID = "QR-код уже оплачен"
EXPIRED = "Срок действия QR-кода истёк"
IDEMPOTENCY_CONFLICT = "Конфликт идемпотентного ключа"


class NspkError(Exception):
    status_code = 400


class QrNotFound(NspkError):
    status_code = 404


class QrConflict(NspkError):
    status_code = 409


class AmountMismatch(NspkError):
    status_code = 422


def db_path() -> Path:
    """Env NSPK_DB_PATH (relative paths resolve against the nspk dir), default nspk/data/nspk.db."""
    raw = os.environ.get("NSPK_DB_PATH")
    if not raw:
        return DEFAULT_DB_PATH
    path = Path(raw)
    return path if path.is_absolute() else NSPK_DIR / path


def connect() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, isolation_level=None, check_same_thread=False, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def get_conn() -> Iterator[sqlite3.Connection]:
    """FastAPI dependency: one connection per request."""
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def write_tx(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """IMMEDIATE takes the write lock up front, so check-then-pay is atomic across processes."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)


def utc_now() -> datetime:
    """Single clock for the service (tests monkeypatch it to simulate expiry)."""
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


# ---------- QR codes ----------

def _status(row: sqlite3.Row, now: datetime) -> str:
    if row["type"] == "static":
        return "active"
    if row["paid_at"] is not None:
        return "paid"
    if now >= datetime.fromisoformat(row["expires_at"]):
        return "expired"
    return "active"


def _last_payment(conn: sqlite3.Connection, qrc_id: str) -> Optional[LastPayment]:
    row = conn.execute(
        "SELECT * FROM payments WHERE qrc_id = ? ORDER BY paid_at DESC, rowid DESC LIMIT 1",
        (qrc_id,),
    ).fetchone()
    if row is None:
        return None
    return LastPayment(operation_id=row["operation_id"], amount=qr.from_kopecks(row["amount_kopecks"]),
                       payer_bank=row["payer_bank"], paid_at=row["paid_at"])


def _row_to_qr(conn: sqlite3.Connection, row: sqlite3.Row, now: datetime) -> QrInfo:
    merchant = get_merchant(row["merchant_id"])
    assert merchant is not None, "merchant registry is static"
    kop = row["amount_kopecks"]
    return QrInfo(
        qrc_id=row["qrc_id"],
        type=row["type"],
        payload=row["payload"],
        merchant=merchant,
        amount=None if kop is None else qr.from_kopecks(kop),
        purpose=row["purpose"],
        status=_status(row, now),
        created_at=row["created_at"],
        expires_at=row["expires_at"],
        last_payment=_last_payment(conn, row["qrc_id"]),
    )


def create_qr(conn: sqlite3.Connection, data: QrCreate) -> QrInfo:
    if get_merchant(data.merchant_id) is None:
        raise QrNotFound("ТСП не найдено")
    now = utc_now()
    qrc_id = qr.new_qrc_id(data.type)
    kop = None if data.amount is None else qr.to_kopecks(data.amount)
    payload = qr.build_payload(qrc_id, data.type, MERCHANT_BANK, kop)
    expires = iso(now + DYNAMIC_TTL) if data.type == "dynamic" else None
    conn.execute(
        "INSERT INTO qr_codes (qrc_id, type, merchant_id, amount_kopecks, purpose, payload, "
        "created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (qrc_id, data.type, data.merchant_id, kop, data.purpose, payload, iso(now), expires),
    )
    return get_qr(conn, qrc_id)  # type: ignore[return-value]


def _qr_row(conn: sqlite3.Connection, qrc_id: str) -> Optional[sqlite3.Row]:
    return conn.execute("SELECT * FROM qr_codes WHERE qrc_id = ?", (qrc_id,)).fetchone()


def get_qr(conn: sqlite3.Connection, qrc_id: str) -> Optional[QrInfo]:
    row = _qr_row(conn, qrc_id)
    return _row_to_qr(conn, row, utc_now()) if row else None


def get_payload(conn: sqlite3.Connection, qrc_id: str) -> Optional[str]:
    row = _qr_row(conn, qrc_id)
    return row["payload"] if row else None


# ---------- payments ----------

def _payment_out(row: sqlite3.Row) -> PaymentOut:
    return PaymentOut(operation_id=row["operation_id"], qrc_id=row["qrc_id"],
                      amount=qr.from_kopecks(row["amount_kopecks"]), paid_at=row["paid_at"])


def _replay(conn: sqlite3.Connection, *, qrc_id: str, kop: int, payer_bank: str,
            payer_ref: str) -> Optional[PaymentOut]:
    """The payment already created with this idempotency key, or None if the key is new.

    Same key with a different qrc_id/amount is a client bug -> 409, nothing is paid.
    """
    row = conn.execute(
        "SELECT p.* FROM payment_keys k JOIN payments p ON p.operation_id = k.operation_id "
        "WHERE k.payer_bank = ? AND k.payer_ref = ?",
        (payer_bank, payer_ref),
    ).fetchone()
    if row is None:
        return None
    if row["qrc_id"] != qrc_id or row["amount_kopecks"] != kop:
        raise QrConflict(IDEMPOTENCY_CONFLICT)
    return _payment_out(row)


def pay(conn: sqlite3.Connection, *, qrc_id: str, amount: float, payer_bank: str,
        payer_ref: Optional[str]) -> PaymentOut:
    """Must be called inside write_tx: a dynamic QR can be paid only once.

    (payer_bank, payer_ref) is an idempotency key: repeating a request returns the original
    operation (checked first, so a retry still succeeds after the QR became paid/expired).
    """
    kop = qr.to_kopecks(amount)
    if payer_ref is not None:
        original = _replay(conn, qrc_id=qrc_id, kop=kop, payer_bank=payer_bank, payer_ref=payer_ref)
        if original is not None:
            return original

    row = _qr_row(conn, qrc_id)
    if row is None:
        raise QrNotFound("QR-код не найден")
    now = utc_now()
    status = _status(row, now)
    if status == "paid":
        raise QrConflict(ALREADY_PAID)
    if status == "expired":
        raise QrConflict(EXPIRED)

    if row["type"] == "dynamic" and kop != row["amount_kopecks"]:
        raise AmountMismatch("Сумма не совпадает с суммой QR-кода")

    paid_at = iso(now)
    if row["type"] == "dynamic":
        # Conditional update as a second guard on top of BEGIN IMMEDIATE.
        updated = conn.execute(
            "UPDATE qr_codes SET paid_at = ? WHERE qrc_id = ? AND paid_at IS NULL", (paid_at, qrc_id)
        ).rowcount
        if updated != 1:
            raise QrConflict(ALREADY_PAID)

    operation_id = qr.new_operation_id()
    conn.execute(
        "INSERT INTO payments (operation_id, qrc_id, amount_kopecks, payer_bank, payer_ref, paid_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (operation_id, qrc_id, kop, payer_bank, payer_ref, paid_at),
    )
    if payer_ref is not None:
        conn.execute("INSERT INTO payment_keys (payer_bank, payer_ref, operation_id) VALUES (?, ?, ?)",
                     (payer_bank, payer_ref, operation_id))
    return PaymentOut(operation_id=operation_id, qrc_id=qrc_id, amount=qr.from_kopecks(kop),
                      paid_at=paid_at)
