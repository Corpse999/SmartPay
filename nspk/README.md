# Demo NSPK — `nspk/`

A stand-in for the payment system operator, used by the SmartPay demo. Contract: `../docs/BLE_PAY.md`
(section 1). Port **8001**.

- registry of 15 demo merchants (fictional legal data and Moscow addresses, real MCC codes, 8-digit terminal ids);
- terminal invoices («счета»): the cashier issues an invoice (amount, optional purpose), it lives **5 minutes**;
  a terminal has one active invoice — issuing a new one cancels the merchant's other waiting invoices;
- «BLE scan» for the bank: `GET /api/nearby` returns waiting invoices (newest first, max 10). **Bluetooth is
  simulated** — browsers cannot act as a BLE peripheral, so "discovery" is this endpoint;
- accepts payments from the bank (`POST /api/payments`); `(payer_bank, payer_ref)` is an idempotency key —
  a repeated request returns the original operation instead of paying twice;
- «Касса» page at `GET /` — a POS-terminal screen: issue an invoice, watch it get paid, cancel it.

| Method | Path | Auth |
|---|---|---|
| GET | `/`, `/api/health`, `/api/merchants` | — |
| POST | `/api/invoices` | — |
| GET | `/api/invoices/{invoice_id}` | — |
| POST | `/api/invoices/{invoice_id}/cancel` | — |
| GET | `/api/nearby` | `X-Bank-Token` |
| POST | `/api/payments` | `X-Bank-Token` |

## Run

```bash
cd nspk
# reuse the backend venv (or create a new one) and install deps:
../backend/.venv/Scripts/python -m pip install -r requirements.txt     # Windows
# ../backend/.venv/bin/python -m pip install -r requirements.txt       # macOS/Linux
../backend/.venv/Scripts/python -m uvicorn nspk_app.main:app --reload --host 127.0.0.1 --port 8001
```

Bind to `127.0.0.1` (uvicorn's default): issuing/cancelling invoices and the cashier page have no authentication.

Open http://localhost:8001/ (cashier), API docs: http://localhost:8001/docs.
Start the bank backend on port 8000 (`../backend/README.md`) to pay invoices from the app.

Env:

| Variable | Default | Meaning |
|---|---|---|
| `NSPK_DB_PATH` | `nspk/data/nspk.db` | SQLite file (relative paths resolve against `nspk/`) |
| `NSPK_BANK_TOKEN` | `demo-bank-token` | shared secret the bank sends as `X-Bank-Token`; the default is a public demo value — change it (in both services) if the port is exposed |

Storage: tables `invoices`, `invoice_payments`, `invoice_payment_keys`. Legacy QR tables (`qr_codes`,
`payments`, `payment_keys`) in an existing database are left as they are — not read, altered or dropped.

## Tests

```bash
cd nspk
../backend/.venv/Scripts/python -m pytest
```

## Layout

- `nspk_app/main.py` — FastAPI app and endpoints (package is `nspk_app`, not `app`, so it can be
  imported next to the bank's `app` package in the end-to-end test)
- `nspk_app/db.py` — SQLite schema, invoices, atomic payment (`BEGIN IMMEDIATE` + conditional `UPDATE`)
- `nspk_app/ids.py` — ids (`secrets`) and kopeck conversion
- `nspk_app/schemas.py` — request/response models and validation
- `nspk_app/merchants.py` — demo merchants
- `nspk_app/static/cashier.html` — the cashier page (single self-contained file)
