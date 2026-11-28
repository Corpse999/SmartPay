import { getCategory } from "./categories";
import type { Card } from "./types";

/** Highest rate a card offers (category or base). */
export function maxRate(card: Pick<Card, "base_rate" | "category_rates">): number {
  return card.category_rates.reduce((m, r) => Math.max(m, r.rate), card.base_rate);
}

/** Category rates sorted desc with category metadata. */
export function sortedCategoryRates(card: Pick<Card, "category_rates">) {
  return [...card.category_rates]
    .sort((a, b) => b.rate - a.rate)
    .map((r) => ({ ...r, meta: getCategory(r.category) }));
}
