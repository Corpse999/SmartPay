"""Pydantic models for the NSPK API (docs/BLE_PAY.md, section 1)."""

from decimal import Decimal
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

InvoiceStatus = Literal["waiting", "paid", "cancelled", "expired"]

INVOICE_ID_PATTERN = r"^B[A-Z0-9]{31}$"
MIN_AMOUNT = 0.01
MAX_AMOUNT = 1_000_000

Amount = Annotated[float, Field(ge=MIN_AMOUNT, le=MAX_AMOUNT)]
Purpose = Annotated[str, StringConstraints(strip_whitespace=True, max_length=140)]


def _whole_kopecks(value: float) -> float:
    if Decimal(repr(value)) != Decimal(repr(value)).quantize(Decimal("0.01")):
        raise ValueError("amount must have at most 2 decimal places")
    return value


class _Strict(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)


class Merchant(BaseModel):
    id: str
    name: str
    legal_name: str
    inn: str
    mcc: str
    city: str
    address: str
    terminal_id: str


class InvoicePayment(BaseModel):
    operation_id: str
    amount: float
    payer_bank: str
    paid_at: str


class Invoice(BaseModel):
    invoice_id: str
    merchant: Merchant
    amount: float
    currency: Literal["RUB"] = "RUB"
    purpose: Optional[str]
    order_number: str
    status: InvoiceStatus
    created_at: str
    expires_at: str
    payment: Optional[InvoicePayment]


class InvoiceCreate(_Strict):
    merchant_id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    amount: Amount
    purpose: Optional[Purpose] = None

    _validate_amount = field_validator("amount")(_whole_kopecks)

    @field_validator("purpose")
    @classmethod
    def _empty_purpose_is_none(cls, value: Optional[str]) -> Optional[str]:
        return value or None


class PaymentCreate(_Strict):
    invoice_id: Annotated[str, StringConstraints(pattern=INVOICE_ID_PATTERN)]
    amount: Amount
    payer_bank: Annotated[str, StringConstraints(pattern=r"^[0-9]{12}$")]
    # Idempotency key (unique per payer_bank). Optional in the contract; the bank always sends it.
    payer_ref: Optional[Annotated[str, StringConstraints(min_length=1, max_length=64)]] = None

    _validate_amount = field_validator("amount")(_whole_kopecks)


class PaymentOut(BaseModel):
    operation_id: str
    invoice_id: str
    amount: float
    status: Literal["accepted"] = "accepted"
    paid_at: str


class StatusOut(BaseModel):
    status: str
