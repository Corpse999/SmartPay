"""Pydantic models for the API contract (docs/API.md)."""

from decimal import Decimal
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.catalog import CARD_COLORS, CATEGORY_IDS

RewardType = Literal["cashback", "points", "miles"]
PaymentSystem = Literal["visa", "mastercard", "mir", "unionpay"]
CardColor = Literal["graphite", "ocean", "violet", "emerald", "sunset", "rose", "gold"]
assert set(CardColor.__args__) == set(CARD_COLORS)  # keep catalog and schema in sync

Name40 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Merchant60 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Last4 = Annotated[str, StringConstraints(pattern=r"^[0-9]{4}$")]
Amount = Annotated[float, Field(ge=0.01, le=10_000_000)]  # at least 1 kopeck, so the stored (rounded) amount is never 0


def _check_category(value: str) -> str:
    if value not in CATEGORY_IDS:
        raise ValueError(f"unknown category: {value}")
    return value


class _Strict(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)


class CategoryRate(_Strict):
    category: str
    rate: float = Field(gt=0, le=100)

    _validate_category = field_validator("category")(_check_category)


class CardInput(_Strict):
    name: Name40
    bank: Name40
    last4: Last4
    payment_system: PaymentSystem
    color: CardColor
    reward_type: RewardType
    point_value: float = Field(default=1.0, gt=0, le=100)
    base_rate: float = Field(ge=0, le=100)
    category_rates: list[CategoryRate] = Field(default_factory=list)
    monthly_cap: Optional[float] = Field(default=None, gt=0)
    is_active: bool = True

    @model_validator(mode="after")
    def _normalize(self) -> "CardInput":
        seen = [r.category for r in self.category_rates]
        if len(seen) != len(set(seen)):
            raise ValueError("category_rates must contain unique categories")
        if self.reward_type == "cashback":
            self.point_value = 1.0
        return self


class Card(CardInput):
    id: int
    created_at: str


class Category(BaseModel):
    id: str
    name: str
    icon: str


class MerchantOut(BaseModel):
    name: str
    category: str


class CardOption(BaseModel):
    card: Card
    rate: float
    is_category_rate: bool
    reward: float
    reward_uncapped: float
    cap_remaining: Optional[float]
    capped: bool
    explanation: str


class Recommendation(BaseModel):
    amount: float
    category: str
    best: Optional[CardOption]
    options: list[CardOption]
    extra_vs_worst: float


class RecommendRequest(_Strict):
    amount: Amount
    category: str

    _validate_category = field_validator("category")(_check_category)


class PaymentRequest(RecommendRequest):
    merchant: Merchant60
    card_id: Optional[int] = None


Channel = Literal["manual", "sbp_qr"]


class Transaction(BaseModel):
    id: int
    card_id: Optional[int]
    card_name: str
    card_last4: str
    merchant: str
    category: str
    amount: float
    reward: float
    best_reward: float
    was_optimal: bool
    created_at: str
    channel: Channel = "manual"
    mcc: Optional[str] = None
    operation_id: Optional[str] = None


class PaymentResponse(BaseModel):
    transaction: Transaction
    recommendation: Recommendation


class QrResolveRequest(_Strict):
    payload: Annotated[str, StringConstraints(min_length=1, max_length=512)]


class QrPayRequest(_Strict):
    qrc_id: Annotated[str, StringConstraints(pattern=r"^A[SD][A-Z0-9]{30}$")]
    amount: Optional[Annotated[float, Field(ge=0.01, le=1_000_000)]] = None  # NSPK limit
    card_id: Optional[int] = None

    @field_validator("amount")
    @classmethod
    def _whole_kopecks(cls, value: Optional[float]) -> Optional[float]:
        if value is not None and Decimal(repr(value)) != Decimal(repr(value)).quantize(Decimal("0.01")):
            raise ValueError("Сумма должна быть в рублях с точностью до копеек")
        return value


class QrMerchant(BaseModel):
    name: str
    legal_name: str
    inn: str
    mcc: str
    city: str


class QrResolve(BaseModel):
    qrc_id: str
    qr_type: Literal["static", "dynamic"]
    merchant: QrMerchant
    category: str
    amount: Optional[float]
    purpose: Optional[str]
    recommendation: Optional[Recommendation]


class CardStat(BaseModel):
    card_id: Optional[int]
    card_name: str
    spent: float
    reward: float


class CategoryStat(BaseModel):
    category: str
    spent: float
    reward: float


class Stats(BaseModel):
    month_spent: float
    month_reward: float
    month_missed: float
    optimal_share: float
    by_card: list[CardStat]
    by_category: list[CategoryStat]


class StatusOut(BaseModel):
    status: str
