// Types mirroring docs/API.md (binding contract).

export type RewardType = "cashback" | "points" | "miles";
export type PaymentSystem = "visa" | "mastercard" | "mir" | "unionpay";
export type CardColor =
  | "graphite"
  | "ocean"
  | "violet"
  | "emerald"
  | "sunset"
  | "rose"
  | "gold";

export interface CategoryRate {
  category: string;
  rate: number;
}

export interface Card {
  id: number;
  name: string;
  bank: string;
  last4: string;
  payment_system: PaymentSystem;
  color: string;
  reward_type: RewardType;
  point_value: number;
  base_rate: number;
  category_rates: CategoryRate[];
  monthly_cap: number | null;
  is_active: boolean;
  created_at: string;
}

export type CardInput = Omit<Card, "id" | "created_at">;

export interface CardOption {
  card: Card;
  rate: number;
  is_category_rate: boolean;
  reward: number;
  reward_uncapped: number;
  cap_remaining: number | null;
  capped: boolean;
  explanation: string;
}

export interface Recommendation {
  amount: number;
  category: string;
  best: CardOption | null;
  options: CardOption[];
  extra_vs_worst: number;
}

export interface Transaction {
  id: number;
  card_id: number | null;
  card_name: string;
  card_last4: string;
  merchant: string;
  category: string;
  amount: number;
  reward: number;
  best_reward: number;
  was_optimal: boolean;
  created_at: string;
  /** How the payment was made (docs/SBP_QR.md). */
  channel: PaymentChannel;
  mcc: string | null;
  /** SBP operation id for QR payments. */
  operation_id: string | null;
}

export type PaymentChannel = "manual" | "sbp_qr";

export interface Category {
  id: string;
  name: string;
  icon: string;
}

export interface Merchant {
  name: string;
  category: string;
}

export interface RecommendInput {
  amount: number;
  category: string;
}

export interface PaymentInput {
  amount: number;
  category: string;
  merchant: string;
  card_id?: number;
}

export interface PaymentResult {
  transaction: Transaction;
  recommendation: Recommendation;
}

/* ---------- SBP QR (docs/SBP_QR.md) ---------- */

export interface QrMerchant {
  name: string;
  legal_name: string;
  inn: string;
  mcc: string;
  city: string;
}

export interface QrResolve {
  qrc_id: string;
  qr_type: "static" | "dynamic";
  merchant: QrMerchant;
  /** Cashback category derived from the MCC. */
  category: string;
  /** null for a static QR: the payer enters the amount. */
  amount: number | null;
  purpose: string | null;
  /** null when amount is null. */
  recommendation: Recommendation | null;
}

export interface QrPayInput {
  qrc_id: string;
  /** Required for a static QR, ignored for a dynamic one. */
  amount?: number;
  /** Only when the user overrides the best card. */
  card_id?: number;
}

export interface StatsByCard {
  card_id: number | null;
  card_name: string;
  spent: number;
  reward: number;
}

export interface StatsByCategory {
  category: string;
  spent: number;
  reward: number;
}

export interface Stats {
  month_spent: number;
  month_reward: number;
  month_missed: number;
  optimal_share: number;
  by_card: StatsByCard[];
  by_category: StatsByCategory[];
}
