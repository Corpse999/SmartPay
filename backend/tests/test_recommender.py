from app.schemas import Card
from app.services.recommender import recommend


def make_card(id, base_rate=1.0, rates=None, reward_type="cashback", point_value=1.0,
              monthly_cap=None, is_active=True):
    return Card(
        id=id, name=f"Card {id}", bank="Bank", last4="0000", payment_system="visa", color="ocean",
        reward_type=reward_type, point_value=point_value, base_rate=base_rate,
        category_rates=[{"category": c, "rate": r} for c, r in (rates or {}).items()],
        monthly_cap=monthly_cap, is_active=is_active, created_at="2026-01-01T00:00:00+00:00",
    )


def test_category_rate_beats_base_rate():
    cards = [make_card(1, base_rate=1.5), make_card(2, base_rate=1, rates={"groceries": 5})]
    rec = recommend(cards, 1000, "groceries", {})
    assert rec.best.card.id == 2
    assert rec.best.rate == 5 and rec.best.is_category_rate
    assert rec.best.reward == 50.0
    assert "Супермаркеты" in rec.best.explanation
    other = rec.options[1]
    assert other.rate == 1.5 and not other.is_category_rate and other.reward == 15.0
    assert rec.extra_vs_worst == 35.0


def test_base_rate_used_for_other_category():
    rec = recommend([make_card(1, base_rate=1, rates={"groceries": 5})], 1000, "taxi", {})
    assert rec.best.rate == 1 and not rec.best.is_category_rate and rec.best.reward == 10.0
    assert rec.extra_vs_worst == 0.0


def test_points_value_multiplies_reward():
    cards = [make_card(1, base_rate=2), make_card(2, base_rate=2, reward_type="points", point_value=1.5)]
    rec = recommend(cards, 1000, "other", {})
    assert rec.best.card.id == 2
    assert rec.best.reward == 30.0 and rec.best.reward_uncapped == 30.0
    assert "баллов" in rec.best.explanation


def test_cap_partially_used():
    card = make_card(1, rates={"cafe": 10}, monthly_cap=3000)
    rec = recommend([card], 5000, "cafe", {1: 2800.0})
    opt = rec.best
    assert opt.reward_uncapped == 500.0
    assert opt.cap_remaining == 200.0
    assert opt.reward == 200.0 and opt.capped
    assert "почти исчерпан" in opt.explanation


def test_cap_exhausted_loses_to_other_card():
    capped = make_card(1, rates={"cafe": 10}, monthly_cap=3000)
    plain = make_card(2, base_rate=1)
    rec = recommend([capped, plain], 1000, "cafe", {1: 3000.0})
    assert rec.best.card.id == 2
    exhausted = rec.options[1]
    assert exhausted.cap_remaining == 0 and exhausted.reward == 0 and exhausted.capped
    assert "исчерпан" in exhausted.explanation


def test_cap_not_reached_is_not_capped():
    rec = recommend([make_card(1, rates={"cafe": 10}, monthly_cap=3000)], 1000, "cafe", {1: 100.0})
    assert rec.best.reward == 100.0 and not rec.best.capped and rec.best.cap_remaining == 2900.0


def test_tie_break_rate_then_cap_then_id():
    # Equal reward: higher rate wins.
    a = make_card(1, base_rate=1, reward_type="points", point_value=2)  # rate 1, reward 20
    b = make_card(2, base_rate=2)                                       # rate 2, reward 20
    rec = recommend([a, b], 1000, "other", {})
    assert [o.card.id for o in rec.options] == [2, 1]

    c = make_card(3, base_rate=1, monthly_cap=100)    # cap_remaining 100
    d = make_card(4, base_rate=1)                     # unlimited -> wins
    rec = recommend([c, d], 1000, "other", {})
    assert [o.card.id for o in rec.options] == [4, 3]

    e = make_card(6, base_rate=1)
    f = make_card(5, base_rate=1)
    rec = recommend([e, f], 1000, "other", {})
    assert [o.card.id for o in rec.options] == [5, 6]


def test_no_cards_and_inactive_skipped():
    rec = recommend([], 1000, "other", {})
    assert rec.best is None and rec.options == [] and rec.extra_vs_worst == 0.0
    rec = recommend([make_card(1, is_active=False)], 1000, "other", {})
    assert rec.best is None and rec.options == []


def test_rounding_two_decimals():
    rec = recommend([make_card(1, base_rate=1.5)], 333.33, "other", {})
    assert rec.best.reward == 5.0  # 4.99995 -> 5.00
    rec = recommend([make_card(1, base_rate=1)], 0.5, "other", {})
    assert rec.best.reward == 0.01  # 0.005 -> half-up
