"""SQLite storage: schema, connection-per-request, row mapping and queries."""

import json
import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from app.money import money
from app.schemas import Card, CardInput, Transaction

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BACKEND_DIR / "data" / "app.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    bank TEXT NOT NULL,
    last4 TEXT NOT NULL,
    payment_system TEXT NOT NULL,
    color TEXT NOT NULL,
    reward_type TEXT NOT NULL,
    point_value REAL NOT NULL,
    base_rate REAL NOT NULL,
    category_rates TEXT NOT NULL,
    monthly_cap REAL,
    is_active INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER REFERENCES cards(id) ON DELETE SET NULL,
    card_name TEXT NOT NULL,
    card_last4 TEXT NOT NULL,
    merchant TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    reward REAL NOT NULL,
    best_reward REAL NOT NULL,
    created_at TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'manual',
    mcc TEXT,
    operation_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_transactions_created_at ON transactions(created_at);
CREATE INDEX IF NOT EXISTS ix_transactions_card_id ON transactions(card_id);
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def db_path() -> Path:
    """Resolve DB path from env DB_PATH (relative paths are relative to the backend dir)."""
    raw = os.environ.get("DB_PATH")
    if not raw:
        return DEFAULT_DB_PATH
    path = Path(raw)
    return path if path.is_absolute() else BACKEND_DIR / path


def connect() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    # isolation_level=None: explicit BEGIN/COMMIT control. A connection is used by one request only,
    # but FastAPI may run the dependency and the endpoint on different worker threads.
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
    """Write transaction; IMMEDIATE takes the write lock up front so read-then-write is atomic."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


# Columns added after the first release: (name, DDL). Old databases get them via ALTER TABLE.
_TRANSACTION_MIGRATIONS: tuple[tuple[str, str], ...] = (
    ("channel", "channel TEXT NOT NULL DEFAULT 'manual'"),
    ("mcc", "mcc TEXT"),
    ("operation_id", "operation_id TEXT"),
)


def _migrate(conn: sqlite3.Connection) -> None:
    """Add missing columns to an existing DB without touching its data."""
    existing = {row["name"] for row in conn.execute("PRAGMA table_info(transactions)").fetchall()}
    for name, ddl in _TRANSACTION_MIGRATIONS:
        if name not in existing:
            conn.execute(f"ALTER TABLE transactions ADD COLUMN {ddl}")  # constant DDL, no user input


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)
    with write_tx(conn):
        _migrate(conn)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def month_prefix(now: Optional[datetime] = None) -> str:
    """'YYYY-MM' of the UTC month; created_at values are UTC ISO strings, so a prefix match works."""
    return (now or utc_now()).astimezone(timezone.utc).strftime("%Y-%m")


# ---------- meta ----------

def get_meta(conn: sqlite3.Connection, key: str) -> Optional[str]:
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


# ---------- cards ----------

def _row_to_card(row: sqlite3.Row) -> Card:
    return Card(
        id=row["id"],
        name=row["name"],
        bank=row["bank"],
        last4=row["last4"],
        payment_system=row["payment_system"],
        color=row["color"],
        reward_type=row["reward_type"],
        point_value=row["point_value"],
        base_rate=row["base_rate"],
        category_rates=json.loads(row["category_rates"]),
        monthly_cap=row["monthly_cap"],
        is_active=bool(row["is_active"]),
        created_at=row["created_at"],
    )


def _card_params(data: CardInput) -> tuple:
    return (
        data.name,
        data.bank,
        data.last4,
        data.payment_system,
        data.color,
        data.reward_type,
        data.point_value,
        data.base_rate,
        json.dumps([r.model_dump() for r in data.category_rates], ensure_ascii=False),
        data.monthly_cap,
        int(data.is_active),
    )


def list_cards(conn: sqlite3.Connection, active_only: bool = False) -> list[Card]:
    sql = "SELECT * FROM cards" + (" WHERE is_active = 1" if active_only else "") + " ORDER BY id"
    return [_row_to_card(r) for r in conn.execute(sql).fetchall()]


def get_card(conn: sqlite3.Connection, card_id: int) -> Optional[Card]:
    row = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
    return _row_to_card(row) if row else None


def create_card(conn: sqlite3.Connection, data: CardInput, created_at: Optional[str] = None) -> Card:
    cur = conn.execute(
        "INSERT INTO cards (name, bank, last4, payment_system, color, reward_type, point_value, "
        "base_rate, category_rates, monthly_cap, is_active, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (*_card_params(data), created_at or iso(utc_now())),
    )
    return get_card(conn, cur.lastrowid)  # type: ignore[return-value]


def update_card(conn: sqlite3.Connection, card_id: int, data: CardInput) -> Optional[Card]:
    cur = conn.execute(
        "UPDATE cards SET name = ?, bank = ?, last4 = ?, payment_system = ?, color = ?, "
        "reward_type = ?, point_value = ?, base_rate = ?, category_rates = ?, monthly_cap = ?, "
        "is_active = ? WHERE id = ?",
        (*_card_params(data), card_id),
    )
    return get_card(conn, card_id) if cur.rowcount else None


def delete_card(conn: sqlite3.Connection, card_id: int) -> bool:
    # FK is ON DELETE SET NULL; transactions keep their card_name/card_last4 snapshot.
    return conn.execute("DELETE FROM cards WHERE id = ?", (card_id,)).rowcount > 0


# ---------- transactions ----------

def _row_to_tx(row: sqlite3.Row) -> Transaction:
    reward, best = row["reward"], row["best_reward"]
    return Transaction(
        id=row["id"],
        card_id=row["card_id"],
        card_name=row["card_name"],
        card_last4=row["card_last4"],
        merchant=row["merchant"],
        category=row["category"],
        amount=row["amount"],
        reward=reward,
        best_reward=best,
        was_optimal=reward >= best - 0.005,
        created_at=row["created_at"],
        channel=row["channel"],
        mcc=row["mcc"],
        operation_id=row["operation_id"],
    )


def rewards_used_this_month(conn: sqlite3.Connection, now: Optional[datetime] = None) -> dict[int, float]:
    rows = conn.execute(
        "SELECT card_id, SUM(reward) AS used FROM transactions "
        "WHERE card_id IS NOT NULL AND substr(created_at, 1, 7) = ? GROUP BY card_id",
        (month_prefix(now),),
    ).fetchall()
    return {r["card_id"]: money(r["used"]) for r in rows}


def insert_transaction(conn: sqlite3.Connection, *, card: Card, merchant: str, category: str,
                       amount: float, reward: float, best_reward: float,
                       created_at: str, channel: str = "manual",
                       mcc: Optional[str] = None) -> Transaction:
    cur = conn.execute(
        "INSERT INTO transactions (card_id, card_name, card_last4, merchant, category, amount, "
        "reward, best_reward, created_at, channel, mcc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (card.id, card.name, card.last4, merchant, category, money(amount), money(reward),
         money(best_reward), created_at, channel, mcc),
    )
    return get_transaction(conn, cur.lastrowid)  # type: ignore[return-value]


def get_transaction(conn: sqlite3.Connection, tx_id: int) -> Optional[Transaction]:
    row = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
    return _row_to_tx(row) if row else None


def set_operation_id(conn: sqlite3.Connection, tx_id: int, operation_id: str) -> Transaction:
    conn.execute("UPDATE transactions SET operation_id = ? WHERE id = ?", (operation_id, tx_id))
    return get_transaction(conn, tx_id)  # type: ignore[return-value]


def list_transactions(conn: sqlite3.Connection, limit: int) -> list[Transaction]:
    rows = conn.execute(
        "SELECT * FROM transactions ORDER BY created_at DESC, id DESC LIMIT ?", (limit,)
    ).fetchall()
    return [_row_to_tx(r) for r in rows]


def month_transactions(conn: sqlite3.Connection, now: Optional[datetime] = None) -> list[Transaction]:
    rows = conn.execute(
        "SELECT * FROM transactions WHERE substr(created_at, 1, 7) = ? ORDER BY id",
        (month_prefix(now),),
    ).fetchall()
    return [_row_to_tx(r) for r in rows]


def wipe(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM transactions")
    conn.execute("DELETE FROM cards")
    conn.execute("DELETE FROM sqlite_sequence WHERE name IN ('cards', 'transactions')")
