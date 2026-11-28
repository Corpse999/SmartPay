# Demo NSPK (СБП) — `nspk/`

A stand-in for the Russian Faster Payments System operator, used by the CashbackPilot demo.
Contract: `../docs/SBP_QR.md`. Port **8001**.

- registry of 15 demo merchants (fictional legal data, real MCC codes);
- issues SBP-style QR links: `https://qr.nspk.demo/{qrcId}?type=02&bank=…&sum=…&cur=RUB&crc=XXXX`
  (dynamic: fixed sum, single-use, valid 15 min; static: no sum, reusable);
- accepts payments from the bank (`POST /api/payments`, header `X-Bank-Token`); `(payer_bank, payer_ref)`
  is an idempotency key — a repeated request returns the original operation instead of paying twice;
- «Касса» page at `GET /` — pick a merchant and amount, show the QR, watch it get paid.

## Run

```bash
cd nspk
# reuse the backend venv (or create a new one) and install deps:
../backend/.venv/Scripts/python -m pip install -r requirements.txt     # Windows
# ../backend/.venv/bin/python -m pip install -r requirements.txt       # macOS/Linux
../backend/.venv/Scripts/python -m uvicorn nspk_app.main:app --reload --host 127.0.0.1 --port 8001
```

Bind to `127.0.0.1` (uvicorn's default): QR issuing and the cashier page have no authentication.

Open http://localhost:8001/ (cashier), API docs: http://localhost:8001/docs.
Start the bank backend on port 8000 (`../backend/README.md`) to pay the QR codes.

Env:

| Variable | Default | Meaning |
|---|---|---|
| `NSPK_DB_PATH` | `nspk/data/nspk.db` | SQLite file (relative paths resolve against `nspk/`) |
| `NSPK_BANK_TOKEN` | `demo-bank-token` | shared secret the bank sends as `X-Bank-Token`; the default is a public demo value — change it (in both services) if the port is exposed |
| `NSPK_QR_HOST` | `qr.nspk.demo` | host used in QR links (must match the bank's setting) |

## Tests

```bash
cd nspk
../backend/.venv/Scripts/python -m pytest
```

## Layout

- `nspk_app/main.py` — FastAPI app and endpoints (package is `nspk_app`, not `app`, so it can be
  imported next to the bank's `app` package in the end-to-end test)
- `nspk_app/db.py` — SQLite schema, QR issuing, atomic payment (`BEGIN IMMEDIATE`)
- `nspk_app/qr.py` — ids (`secrets`), link builder, SVG rendering (`segno`)
- `nspk_app/crc.py` — CRC-16/CCITT-FALSE
- `nspk_app/merchants.py` — demo merchants
- `nspk_app/static/cashier.html` — the cashier page (single self-contained file)
