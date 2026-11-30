"""NSPK SQLite storage: terminal invoices and their payments (stdlib sqlite3, parameterized SQL only)."""

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from nspk_app import ids
from nspk_app.merchants import get_merchant
from nspk_app.schemas import Invoice, InvoiceCreate, InvoicePayment, PaymentOut

NSPK_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = NSPK_DIR / "data" / "nspk.db"
INVOICE_TTL = timedelta(minutes=5)
NEARBY_LIMIT = 10
ORDER_NUMBER_MODULO = 1_000_000  # order_number is 6 digits; the counter wraps after 999999

# Legacy QR tables (qr_codes, payments, payment_keys) may exist in older databases. They are left
# untouched: not created, not read, not altered, not dropped.
SCHEMA = """
CREATE TABLE IF NOT EXISTS invoices (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,  -- source of order_number, never reused
    invoice_id TEXT NOT NULL UNIQUE,
    merchant_id TEXT NOT NULL,
    amount_kopecks INTEGER NOT NULL CHECK (amount_kopecks > 0),
    purpose TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    paid_at TEXT,
    cancelled_at TEXT,
    CHECK (paid_at IS NULL OR cancelled_at IS NULL)
);
-- Open (not paid, not cancelled) invoices: the nearby scan and "one active invoice per terminal".
CREATE INDEX IF NOT EXISTS ix_invoices_open ON invoices(merchant_id, expires_at)
    WHERE paid_at IS NULL AND cancelled_at IS NULL;
CREATE TABLE IF NOT EXISTS invoice_payments (
    operation_id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL UNIQUE REFERENCES invoices(invoice_id),  -- an invoice is paid at most once
    amount_kopecks INTEGER NOT NULL,
    payer_bank TEXT NOT NULL,
    payer_ref TEXT,
    paid_at TEXT NOT NULL
);
-- Idempotency keys: (payer_bank, payer_ref) -> the payment it created.
CREATE TABLE IF NOT EXISTS invoice_payment_keys (
    payer_bank TEXT NOT NULL,
    payer_ref TEXT NOT NULL,
    operation_id TEXT NOT NULL REFERENCES invoice_payments(operation_id),
    PRIMARY KEY (payer_bank, payer_ref)
);
"""

MERCHANT_NOT_FOUND = "ТСП не найдено"
INVOICE_NOT_FOUND = "Счёт не найден"
ALREADY_PAID = "Счёт уже оплачен"
CANCELLED = "Счёт отменён"
EXPIRED = "Срок действия счёта истёк"
AMOUNT_MISMATCH = "Сумма не совпадает с суммой счёта"
IDEMPOTENCY_CONFLICT = "Конфликт идемпотентного ключа"


class NspkError(Exception):
    status_code = 400


class NotFound(NspkError):
    status_code = 404


class Conflict(NspkError):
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
    """IMMEDIATE takes the write lock up front, so check-then-write is atomic across processes."""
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
    """UTC ISO-8601 with seconds. All stored timestamps use this format, so they compare as strings."""
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


# ---------- invoices ----------

def _status(row: sqlite3.Row, now: datetime) -> str:
    if row["paid_at"] is not None:
        return "paid"
    if row["cancelled_at"] is not None:
        return "cancelled"
    if now >= datetime.fromisoformat(row["expires_at"]):
        return "expired"
    return "waiting"


def _payment(conn: sqlite3.Connection, invoice_id: str) -> Optional[InvoicePayment]:
    row = conn.execute("SELECT * FROM invoice_payments WHERE invoice_id = ?", (invoice_id,)).fetchone()
    if row is None:
        return None
    return InvoicePayment(operation_id=row["operation_id"], amount=ids.from_kopecks(row["amount_kopecks"]),
                          payer_bank=row["payer_bank"], paid_at=row["paid_at"])


def _row_to_invoice(conn: sqlite3.Connection, row: sqlite3.Row, now: datetime) -> Invoice:
    merchant = get_merchant(row["merchant_id"])
    assert merchant is not None, "merchant registry is static"
    status = _status(row, now)
    return Invoice(
        invoice_id=row["invoice_id"],
        merchant=merchant,
        amount=ids.from_kopecks(row["amount_kopecks"]),
        purpose=row["purpose"],
        order_number=f"{row['seq'] % ORDER_NUMBER_MODULO:06d}",
        status=status,
        created_at=row["created_at"],
        expires_at=row["expires_at"],
        payment=_payment(conn, row["invoice_id"]) if status == "paid" else None,
    )


def _invoice_row(conn: sqlite3.Connection, invoice_id: str) -> Optional[sqlite3.Row]:
    return conn.execute("SELECT * FROM invoices WHERE invoice_id = ?", (invoice_id,)).fetchone()


def get_invoice(conn: sqlite3.Connection, invoice_id: str) -> Optional[Invoice]:
    row = _invoice_row(conn, invoice_id)
    return _row_to_invoice(conn, row, utc_now()) if row else None


def create_invoice(conn: sqlite3.Connection, data: InvoiceCreate) -> Invoice:
    """Must be called inside write_tx. A terminal has one active invoice: issuing a new one cancels
    the merchant's other waiting invoices (expired ones keep their status)."""
    if get_merchant(data.merchant_id) is None:
        raise NotFound(MERCHANT_NOT_FOUND)
    now = utc_now()
    now_iso = iso(now)
    conn.execute(
        "UPDATE invoices SET cancelled_at = ? WHERE merchant_id = ? AND paid_at IS NULL "
        "AND cancelled_at IS NULL AND expires_at > ?",
        (now_iso, data.merchant_id, now_iso),
    )
    invoice_id = ids.new_invoice_id()
    conn.execute(
        "INSERT INTO invoices (invoice_id, merchant_id, amount_kopecks, purpose, created_at, expires_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (invoice_id, data.merchant_id, ids.to_kopecks(data.amount), data.purpose, now_iso,
         iso(now + INVOICE_TTL)),
    )
    return _row_to_invoice(conn, _invoice_row(conn, invoice_id), now)  # type: ignore[arg-type]


def cancel_invoice(conn: sqlite3.Connection, invoice_id: str) -> Invoice:
    """Must be called inside write_tx. waiting -> cancelled; cancelled/expired are returned as is."""
    row = _invoice_row(conn, invoice_id)
    if row is None:
        raise NotFound(INVOICE_NOT_FOUND)
    now = utc_now()
    status = _status(row, now)
    if status == "paid":
        raise Conflict(ALREADY_PAID)
    if status == "waiting":
        conn.execute(
            "UPDATE invoices SET cancelled_at = ? WHERE invoice_id = ? AND paid_at IS NULL "
            "AND cancelled_at IS NULL",
            (iso(now), invoice_id),
        )
        row = _invoice_row(conn, invoice_id)
    return _row_to_invoice(conn, row, now)  # type: ignore[arg-type]


def nearby_invoices(conn: sqlite3.Connection) -> list[Invoice]:
    """The "BLE scan": waiting invoices, newest first, at most NEARBY_LIMIT."""
    now = utc_now()
    rows = conn.execute(
        "SELECT * FROM invoices WHERE paid_at IS NULL AND cancelled_at IS NULL AND expires_at > ? "
        "ORDER BY seq DESC LIMIT ?",
        (iso(now), NEARBY_LIMIT),
    ).fetchall()
    return [_row_to_invoice(conn, row, now) for row in rows]


# ---------- payments ----------

def _payment_out(row: sqlite3.Row) -> PaymentOut:
    return PaymentOut(operation_id=row["operation_id"], invoice_id=row["invoice_id"],
                      amount=ids.from_kopecks(row["amount_kopecks"]), paid_at=row["paid_at"])


def _replay(conn: sqlite3.Connection, *, invoice_id: str, kop: int, payer_bank: str,
            payer_ref: str) -> Optional[PaymentOut]:
    """The payment already created with this idempotency key, or None if the key is new.

    Same key with a different invoice/amount is a client bug -> 409, nothing is paid.
    """
    row = conn.execute(
        "SELECT p.* FROM invoice_payment_keys k JOIN invoice_payments p ON p.operation_id = k.operation_id "
        "WHERE k.payer_bank = ? AND k.payer_ref = ?",
        (payer_bank, payer_ref),
    ).fetchone()
    if row is None:
        return None
    if row["invoice_id"] != invoice_id or row["amount_kopecks"] != kop:
        raise Conflict(IDEMPOTENCY_CONFLICT)
    return _payment_out(row)


def pay(conn: sqlite3.Connection, *, invoice_id: str, amount: float, payer_bank: str,
        payer_ref: Optional[str]) -> PaymentOut:
    """Must be called inside write_tx: an invoice can be paid only once.

    (payer_bank, payer_ref) is an idempotency key: repeating a request returns the original
    operation (checked first, so a retry still succeeds after the invoice became paid/expired).
    """
    kop = ids.to_kopecks(amount)
    if payer_ref is not None:
        original = _replay(conn, invoice_id=invoice_id, kop=kop, payer_bank=payer_bank, payer_ref=payer_ref)
        if original is not None:
            return original

    row = _invoice_row(conn, invoice_id)
    if row is None:
        raise NotFound(INVOICE_NOT_FOUND)
    now = utc_now()
    status = _status(row, now)
    if status == "paid":
        raise Conflict(ALREADY_PAID)
    if status == "cancelled":
        raise Conflict(CANCELLED)
    if status == "expired":
        raise Conflict(EXPIRED)
    if kop != row["amount_kopecks"]:
        raise AmountMismatch(AMOUNT_MISMATCH)

    paid_at = iso(now)
    # Conditional update as a second guard on top of BEGIN IMMEDIATE.
    updated = conn.execute(
        "UPDATE invoices SET paid_at = ? WHERE invoice_id = ? AND paid_at IS NULL AND cancelled_at IS NULL",
        (paid_at, invoice_id),
    ).rowcount
    if updated != 1:
        raise Conflict(ALREADY_PAID)

    operation_id = ids.new_operation_id()
    conn.execute(
        "INSERT INTO invoice_payments (operation_id, invoice_id, amount_kopecks, payer_bank, payer_ref, paid_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (operation_id, invoice_id, kop, payer_bank, payer_ref, paid_at),
    )
    if payer_ref is not None:
        conn.execute("INSERT INTO invoice_payment_keys (payer_bank, payer_ref, operation_id) VALUES (?, ?, ?)",
                     (payer_bank, payer_ref, operation_id))
    return PaymentOut(operation_id=operation_id, invoice_id=invoice_id, amount=ids.from_kopecks(kop),
                      paid_at=paid_at)
