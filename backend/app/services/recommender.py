"""Pure card ranking logic (no DB access) — implements the ranking algorithm in docs/API.md."""

from collections.abc import Iterable, Mapping
from typing import Optional

from app.catalog import CATEGORY_NAMES
from app.money import money
from app.schemas import Card, CardOption, Recommendation

# Below this share of the cap left before the purchase we warn that the limit is almost used up.
_CAP_LOW_SHARE = 0.1


def _fmt_rate(rate: float) -> str:
    return f"{rate:g}%"


def _fmt_rub(value: float) -> str:
    return f"{value:,.2f}".replace(",", " ").replace(".00", "") + " ₽"


def _explain(card: Card, rate: float, is_category: bool, category: str,
             cap_remaining: Optional[float], capped: bool) -> str:
    if is_category:
        text = f"{_fmt_rate(rate)} в категории «{CATEGORY_NAMES.get(category, category)}»"
    elif rate > 0:
        text = f"{_fmt_rate(rate)} на все покупки"
    else:
        text = "Нет вознаграждения за эту покупку"

    if card.reward_type != "cashback" and rate > 0:
        unit = "миль" if card.reward_type == "miles" else "баллов"
        text += f" ({unit}, 1 = {card.point_value:g} ₽)"

    if cap_remaining is not None:
        if cap_remaining <= 0:
            text += ". Лимит кэшбэка исчерпан"
        elif capped:
            text += f". Лимит кэшбэка почти исчерпан: осталось {_fmt_rub(cap_remaining)}"
        elif card.monthly_cap and cap_remaining < card.monthly_cap * _CAP_LOW_SHARE:
            text += f". Лимит кэшбэка почти исчерпан: осталось {_fmt_rub(cap_remaining)}"
    return text


def evaluate_card(card: Card, amount: float, category: str, used_this_month: float) -> CardOption:
    category_rate = next((r.rate for r in card.category_rates if r.category == category), None)
    is_category = category_rate is not None
    rate = category_rate if is_category else card.base_rate

    reward_uncapped = money(amount * rate / 100 * card.point_value)
    cap_remaining: Optional[float] = None
    reward = reward_uncapped
    capped = False
    if card.monthly_cap is not None:
        cap_remaining = money(max(0.0, card.monthly_cap - used_this_month))
        if reward_uncapped > cap_remaining:
            reward = cap_remaining
            capped = True

    return CardOption(
        card=card,
        rate=rate,
        is_category_rate=is_category,
        reward=reward,
        reward_uncapped=reward_uncapped,
        cap_remaining=cap_remaining,
        capped=capped,
        explanation=_explain(card, rate, is_category, category, cap_remaining, capped),
    )


def _sort_key(option: CardOption) -> tuple:
    cap = float("inf") if option.cap_remaining is None else option.cap_remaining
    return (-option.reward, -option.rate, -cap, option.card.id)


def recommend(cards: Iterable[Card], amount: float, category: str,
              used_this_month: Mapping[int, float]) -> Recommendation:
    """Rank active cards for a purchase.

    used_this_month: card_id -> sum of rewards already earned on that card this calendar month (UTC).
    """
    options = [
        evaluate_card(card, amount, category, used_this_month.get(card.id, 0.0))
        for card in cards
        if card.is_active
    ]
    options.sort(key=_sort_key)
    best = options[0] if options else None
    extra = money(options[0].reward - options[-1].reward) if len(options) >= 2 else 0.0
    return Recommendation(
        amount=money(amount),
        category=category,
        best=best,
        options=options,
        extra_vs_worst=extra,
    )
