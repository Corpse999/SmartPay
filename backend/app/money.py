"""Money rounding helper: half-up to 2 decimals (avoids float banker's rounding surprises)."""

from decimal import ROUND_HALF_UP, Decimal


def money(value: float) -> float:
    return float(Decimal(repr(float(value))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
