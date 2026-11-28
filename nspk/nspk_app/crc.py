"""CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, xorout 0) — see docs/SBP_QR.md."""


def crc16(data: str | bytes) -> int:
    raw = data.encode("utf-8") if isinstance(data, str) else data
    crc = 0xFFFF
    for byte in raw:
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if crc & 0x8000 else (crc << 1)
            crc &= 0xFFFF
    return crc


def crc16_hex(data: str | bytes) -> str:
    """4 upper-case hex characters, as used in the QR link."""
    return f"{crc16(data):04X}"
