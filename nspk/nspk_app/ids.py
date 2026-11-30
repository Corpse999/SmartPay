"""Identifiers (cryptographically random, `secrets`) and kopeck conversion."""

import secrets
import string
from decimal import ROUND_HALF_UP, Decimal

_ALPHABET = string.ascii_uppercase + string.digits


def _random_chars(n: int) -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(n))


def new_invoice_id() -> str:
    """'B' + 31 random chars [A-Z0-9] (32 chars total)."""
    return "B" + _random_chars(31)


def new_operation_id() -> str:
    """'A' + 31 random chars [A-Z0-9] (32 chars total)."""
    return "A" + _random_chars(31)


def to_kopecks(amount: float) -> int:
    return int((Decimal(repr(float(amount))) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def from_kopecks(kopecks: int) -> float:
    return float(Decimal(kopecks) / 100)
