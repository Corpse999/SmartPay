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
  /** How the payment was made (docs/BLE_PAY.md). */
  channel: PaymentChannel;
  mcc: string | null;
  /** Payment-system operation id (Bluetooth and legacy SBP QR payments). */
  operation_id: string | null;
}

/** `sbp_qr` only appears in legacy history records. */
export type PaymentChannel = "manual" | "sbp_qr" | "ble";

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

/* ---------- Bluetooth payment (docs/BLE_PAY.md) ---------- */

export interface BleMerchant {
  name: string;
  legal_name: string;
  inn: string;
  mcc: string;
  city: string;
  address: string;
  /** 8-digit terminal id. */
  terminal_id: string;
}

/** A waiting bill broadcast by a terminal nearby. */
export interface NearbyInvoice {
  invoice_id: string;
  merchant: BleMerchant;
  /** Cashback category derived from the MCC. */
  category: string;
  amount: number;
  purpose: string | null;
  /** 6 digits with leading zeros. */
  order_number: string;
  created_at: string;
  expires_at: string;
  /** Card ranking for this amount; `best` is null when there are no active cards. */
  recommendation: Recommendation;
}

export interface BlePayInput {
  invoice_id: string;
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
