# SmartPay — backend

FastAPI + SQLite API for the SmartPay demo. API contract: `../docs/API.md`.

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

## Payment by Bluetooth (demo)

Contract: `../docs/BLE_PAY.md`. Bluetooth is simulated: "scanning for a terminal nearby" is a poll of the
demo NSPK (`../nspk`, port 8001).

- `GET /api/ble/nearby` — waiting invoices of terminals "nearby" (NSPK `GET /api/nearby`), each with
  merchant details, cashback category (from MCC) and card ranking for the invoice amount
  (`best: null` if there are no active cards). Malformed or non-waiting items from NSPK are dropped;
  NSPK down / invalid response -> 502.
- `POST /api/ble/pay` `{invoice_id, card_id?}` -> 201 `PaymentResponse`. The amount comes from the
  invoice. The invoice is fetched outside the DB lock, then in one write transaction the bank ranks
  cards, records the transaction (`channel = "ble"`), pays at NSPK with a per-request idempotency key
  `payer_ref` and stores `operation_id`. An unknown outcome (timeout, 5xx, malformed/inconsistent
  response) is retried with the same key; a definite NSPK rejection rolls the transaction back.
  If every attempt is ambiguous the user gets 502 "статус платежа уточняется" and `payer_ref` is logged
  for reconciliation.

Old `sbp_qr` transactions stay readable in the history; the QR endpoints were removed.

Env (same values as in the NSPK service):

- `NSPK_URL` — NSPK base URL, default `http://localhost:8001` (timeout 5 s; env proxies and redirects
  are ignored so the token goes only there)
- `NSPK_BANK_TOKEN` — shared secret sent as `X-Bank-Token`, default `demo-bank-token`
  (a public demo value: set your own secret in both services if NSPK is reachable by anyone else)

To try the full flow, start NSPK too (see `../nspk/README.md`), issue an invoice on the cashier page
http://localhost:8001/ and call `GET /api/ble/nearby`, then `POST /api/ble/pay`.

## Tests

```bash
cd backend
pytest
```

Tests use a temporary SQLite DB per test. NSPK is replaced with a fake in `tests/test_ble.py`;
the end-to-end tests there run the real NSPK app (`../nspk`) in-process (skipped if it is absent).

## Layout

- `app/main.py` — app, CORS, routers, startup seed
- `app/db.py` — schema, connection-per-request, SQL (parameterized)
- `app/schemas.py` — Pydantic models / validation
- `app/catalog.py` — categories, merchants, card colors
- `app/services/recommender.py` — pure ranking function
- `app/services/payments.py` — payment recording
- `app/mcc.py` — MCC → cashback category
- `app/terminal.py` — NSPK terminal client (stdlib `urllib`), response validation
- `app/seed.py` — demo data
- `app/routers/` — HTTP endpoints (`ble.py` — payment by Bluetooth)
