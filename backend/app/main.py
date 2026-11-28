"""CashbackPilot API — FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import db, seed
from app.routers import cards, meta, payments, qr


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    conn = db.connect()
    try:
        db.init_db(conn)
        seed.seed_if_needed(conn)
    finally:
        conn.close()
    yield


app = FastAPI(title="CashbackPilot API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Confirm-Reset"],
)

app.include_router(meta.router)
app.include_router(cards.router)
app.include_router(payments.router)
app.include_router(qr.router)
