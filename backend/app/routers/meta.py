import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException

from app import db, seed
from app.catalog import CATEGORIES, MERCHANTS
from app.schemas import Category, MerchantOut, StatusOut

router = APIRouter(prefix="/api", tags=["meta"])


@router.get("/health", response_model=StatusOut)
def health() -> StatusOut:
    return StatusOut(status="ok")


@router.get("/categories", response_model=list[Category])
def categories() -> list[dict]:
    return CATEGORIES


@router.get("/merchants", response_model=list[MerchantOut])
def merchants() -> list[dict]:
    return MERCHANTS


DEMO_RESET_HEADER = "X-Confirm-Reset"


@router.post("/demo/reset", response_model=StatusOut)
def demo_reset(
    conn: sqlite3.Connection = Depends(db.get_conn),
    confirm: Optional[str] = Header(default=None, alias=DEMO_RESET_HEADER),
) -> StatusOut:
    # A custom header cannot be sent cross-site without a CORS preflight, which our CORS
    # policy rejects for foreign origins — so other websites cannot wipe the data.
    if confirm != "yes":
        raise HTTPException(status_code=400, detail=f"Требуется заголовок {DEMO_RESET_HEADER}: yes")
    seed.reset(conn)
    return StatusOut(status="ok")
