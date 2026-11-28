"""Pydantic models for the NSPK API (docs/SBP_QR.md)."""

from decimal import Decimal
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

QrType = Literal["static", "dynamic"]
QrStatus = Literal["active", "paid", "expired"]

QRC_ID_PATTERN = r"^A[SD][A-Z0-9]{30}$"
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


class LastPayment(BaseModel):
    operation_id: str
    amount: float
    payer_bank: str
    paid_at: str


class QrInfo(BaseModel):
    qrc_id: str
    type: QrType
    payload: str
    merchant: Merchant
    amount: Optional[float]
    currency: Literal["RUB"] = "RUB"
    purpose: Optional[str]
    status: QrStatus
    created_at: str
    expires_at: Optional[str]
    last_payment: Optional[LastPayment]


class QrCreate(_Strict):
    merchant_id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    type: QrType
    amount: Optional[Amount] = None
    purpose: Optional[Purpose] = None

    _validate_amount = field_validator("amount")(
        lambda v: v if v is None else _whole_kopecks(v)
    )

    @model_validator(mode="after")
    def _check_amount_for_type(self) -> "QrCreate":
        if self.type == "dynamic" and self.amount is None:
            raise ValueError("amount is required for a dynamic QR")
        if self.type == "static" and self.amount is not None:
            raise ValueError("amount is not allowed for a static QR")
        if self.purpose == "":
            self.purpose = None
        return self


class PaymentCreate(_Strict):
    qrc_id: Annotated[str, StringConstraints(pattern=QRC_ID_PATTERN)]
    amount: Amount
    payer_bank: Annotated[str, StringConstraints(pattern=r"^[0-9]{12}$")]
    # Idempotency key (unique per payer_bank). Optional for backward compatibility; the bank always sends it.
    payer_ref: Optional[Annotated[str, StringConstraints(min_length=1, max_length=64)]] = None

    _validate_amount = field_validator("amount")(_whole_kopecks)


class PaymentOut(BaseModel):
    operation_id: str
    qrc_id: str
    amount: float
    status: Literal["accepted"] = "accepted"
    paid_at: str


class StatusOut(BaseModel):
    status: str
