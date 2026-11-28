"""QR identifiers, the SBP-style payment link and its SVG rendering."""

import io
import os
import secrets
import string
from decimal import ROUND_HALF_UP, Decimal

import segno

from nspk_app.crc import crc16_hex

_ALPHABET = string.ascii_uppercase + string.digits
DEFAULT_QR_HOST = "qr.nspk.demo"
TYPE_CODES = {"static": "01", "dynamic": "02"}
ID_PREFIXES = {"static": "AS", "dynamic": "AD"}


def qr_host() -> str:
    return os.environ.get("NSPK_QR_HOST") or DEFAULT_QR_HOST


def _random_chars(n: int) -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(n))


def new_qrc_id(qr_type: str) -> str:
    """32 chars [A-Z0-9]: 'AS' (static) / 'AD' (dynamic) + 30 random chars."""
    return ID_PREFIXES[qr_type] + _random_chars(30)


def new_operation_id() -> str:
    """'A' + 31 random chars [A-Z0-9]."""
    return "A" + _random_chars(31)


def to_kopecks(amount: float) -> int:
    return int((Decimal(repr(float(amount))) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def from_kopecks(kopecks: int) -> float:
    return float(Decimal(kopecks) / 100)


def build_payload(qrc_id: str, qr_type: str, bank: str, sum_kopecks: int | None) -> str:
    """https://{host}/{qrcId}?type=..&bank=..[&sum=..]&cur=RUB&crc=XXXX (params in this exact order)."""
    params = [f"type={TYPE_CODES[qr_type]}", f"bank={bank}"]
    if sum_kopecks is not None:
        params.append(f"sum={sum_kopecks}")
    params.append("cur=RUB")
    body = f"https://{qr_host()}/{qrc_id}?" + "&".join(params)
    return f"{body}&crc={crc16_hex(body)}"


def render_svg(payload: str) -> str:
    """Dark modules on white with a quiet zone — scanners need the contrast regardless of UI theme."""
    qr = segno.make_qr(payload, error="m")
    buf = io.BytesIO()
    qr.save(buf, kind="svg", scale=8, border=4, dark="#000000", light="#ffffff",
            xmldecl=False, svgns=True, omitsize=True, title="QR-код СБП")
    return buf.getvalue().decode("utf-8")
