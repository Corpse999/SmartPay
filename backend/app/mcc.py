"""MCC (merchant category code) -> cashback category (category of NSPK merchants, docs/BLE_PAY.md)."""

DEFAULT_CATEGORY = "other"

_EXACT: dict[str, tuple[int, ...]] = {
    "groceries": (5411, 5422, 5441, 5451, 5462, 5499),
    "restaurants": (5812,),
    "cafe": (5813, 5814),
    "taxi": (4121,),
    "transport": (4111, 4112, 4131),
    "fuel": (5541, 5542, 5983),
    "pharmacy": (5122, 5912),
    "clothing": (5611, 5621, 5631, 5651, 5661, 5691, 5699),
    "electronics": (5045, 5722, 5732, 5734),
    "marketplace": (5262, 5300, 5310, 5311, 5399, 5964, 5969),
    "travel": (4411, 4511, 4722, 7011),
    "entertainment": (5815, 5816, 5817, 5818, 7832, 7841, 7922, 7996, 7999),
    "beauty": (5977, 7230, 7298),
    "utilities": (4814, 4899, 4900),
}

# Inclusive ranges: airlines (3000-3350) and hotels/car rental (3501-3999).
_RANGES: tuple[tuple[int, int, str], ...] = (
    (3000, 3350, "travel"),
    (3501, 3999, "travel"),
)

_BY_CODE: dict[int, str] = {code: cat for cat, codes in _EXACT.items() for code in codes}


def category_for_mcc(mcc: str) -> str:
    """Category id for a 4-digit MCC string; anything unknown or malformed -> 'other'."""
    if len(mcc) != 4 or not mcc.isascii() or not mcc.isdigit():
        return DEFAULT_CATEGORY
    code = int(mcc)
    if code in _BY_CODE:
        return _BY_CODE[code]
    for low, high, category in _RANGES:
        if low <= code <= high:
            return category
    return DEFAULT_CATEGORY
