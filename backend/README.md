# CashbackPilot — backend

FastAPI + SQLite API for the CashbackPilot demo. API contract: `../docs/API.md`.

## Run

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Bind to `127.0.0.1` (uvicorn's default) — the demo has no user authentication; don't expose it to a network.

- API: http://localhost:8000/api/health, interactive docs: http://localhost:8000/docs
- DB file: env `DB_PATH` (default `backend/data/app.db`; relative paths resolve against `backend/`).
- On first start with a new DB, 4 demo cards and 8 demo transactions are seeded.
  `POST /api/demo/reset` wipes everything and re-seeds.
- CORS allows `http://localhost:3000` and `http://127.0.0.1:3000`.
- Existing databases are migrated on startup (new `transactions` columns `channel`, `mcc`,
  `operation_id` are added with `ALTER TABLE`; data is kept).

## SBP QR payments

Contract: `../docs/SBP_QR.md`. `POST /api/qr/resolve` parses a scanned SBP link (strict format + CRC),
asks the demo NSPK (`../nspk`, port 8001) for merchant/amount, maps MCC to a cashback category and
ranks cards; `POST /api/qr/pay` resolves the QR (outside the DB lock), then in one write transaction
records the transaction and pays at NSPK with a per-attempt idempotency key `payer_ref`. An unknown
outcome (timeout, 5xx, malformed response) is retried with the same key; a definite NSPK rejection
rolls the transaction back. See `../docs/SBP_QR.md` for the remaining reconciliation gap.

Env (same values as in the NSPK service):

- `NSPK_URL` — NSPK base URL, default `http://localhost:8001` (timeout 5 s)
- `NSPK_BANK_TOKEN` — shared secret sent as `X-Bank-Token`, default `demo-bank-token`
  (a public demo value: set your own secret in both services if NSPK is reachable by anyone else)
- `NSPK_QR_HOST` — the only accepted QR link host, default `qr.nspk.demo`

To try the full flow, start NSPK too (see `../nspk/README.md`), open the cashier page
http://localhost:8001/ and paste the generated link into `POST /api/qr/resolve`.

## Tests

```bash
cd backend
pytest
```

Tests use a temporary SQLite DB per test. NSPK is replaced with a fake in `tests/test_sbp.py`;
one end-to-end test runs the real NSPK app in-process (needs `segno`, i.e.
`pip install -r ../nspk/requirements.txt`; it is skipped if `segno` is missing).

## Layout

- `app/main.py` — app, CORS, routers, startup seed
- `app/db.py` — schema, connection-per-request, SQL (parameterized)
- `app/schemas.py` — Pydantic models / validation
- `app/catalog.py` — categories, merchants, card colors
- `app/services/recommender.py` — pure ranking function
- `app/services/payments.py` — payment recording
- `app/mcc.py` — MCC → cashback category
- `app/sbp.py` — SBP QR link parser, NSPK HTTP client (stdlib `urllib`)
- `app/seed.py` — demo data
- `app/routers/` — HTTP endpoints (`qr.py` — SBP QR)
