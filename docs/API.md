# SmartPay — API Contract (MVP)

Single-user demo. No auth. All money in RUB, numbers as JSON floats rounded to 2 decimals.
Base URL: backend runs on `http://localhost:8000`, all routes prefixed with `/api`.
Frontend calls `/api/*` on its own origin; Next.js rewrites proxy to the backend (`BACKEND_URL`, default `http://localhost:8000`).

Errors: FastAPI standard — `{"detail": "..."}` (string) or a 422 validation list. Status codes: 200/201/204, 404 (not found), 409 (no active cards), 422 (validation).

## Categories (fixed, ids are stable)

| id | name (ru) | icon (emoji) |
|---|---|---|
| groceries | Супермаркеты | 🛒 |
| restaurants | Рестораны | 🍽️ |
| cafe | Кафе и фастфуд | ☕ |
| taxi | Такси | 🚕 |
| transport | Транспорт | 🚇 |
| fuel | АЗС | ⛽ |
| pharmacy | Аптеки | 💊 |
| clothing | Одежда и обувь | 👕 |
| electronics | Электроника | 💻 |
| marketplace | Маркетплейсы | 📦 |
| travel | Путешествия | ✈️ |
| entertainment | Развлечения | 🎬 |
| beauty | Красота | 💅 |
| utilities | ЖКУ и связь | 💡 |
| other | Прочее | 💳 |

## Data types

```ts
type RewardType = "cashback" | "points" | "miles";
type PaymentSystem = "visa" | "mastercard" | "mir" | "unionpay";

interface CategoryRate { category: string; rate: number }   // rate: percent, 0 < rate <= 100

interface Card {
  id: number;
  name: string;            // 1..40 chars, e.g. "Tinkoff Black"
  bank: string;            // 1..40 chars
  last4: string;           // exactly 4 digits
  payment_system: PaymentSystem;
  color: string;           // one of: "graphite","ocean","violet","emerald","sunset","rose","gold"
  reward_type: RewardType;
  point_value: number;     // RUB per 1 point/mile; for cashback always 1.0. 0 < v <= 100
  base_rate: number;       // percent on all purchases, 0..100
  category_rates: CategoryRate[];   // unique categories, valid ids only
  monthly_cap: number | null;       // max reward in RUB per calendar month, null = unlimited, > 0
  is_active: boolean;
  created_at: string;      // ISO 8601
}

interface CardInput = Omit<Card, "id" | "created_at">  // is_active defaults true, point_value defaults 1, monthly_cap defaults null

interface CardOption {
  card: Card;
  rate: number;              // effective percent applied (category or base)
  is_category_rate: boolean;
  reward: number;            // RUB value after cap
  reward_uncapped: number;   // RUB value before cap
  cap_remaining: number | null;  // RUB left under cap this month BEFORE this purchase
  capped: boolean;           // true if cap reduced the reward
  explanation: string;       // ru, e.g. "5% в категории «Супермаркеты»" / "Лимит кэшбэка почти исчерпан"
}

interface Recommendation {
  amount: number;
  category: string;
  best: CardOption | null;    // null if no active cards
  options: CardOption[];      // all active cards, sorted best first
  extra_vs_worst: number;     // best.reward - worst.reward (0 if <2 cards)
}

interface Transaction {
  id: number;
  card_id: number | null;     // null if card was deleted
  card_name: string;          // snapshot
  card_last4: string;         // snapshot
  merchant: string;
  category: string;
  amount: number;
  reward: number;             // RUB
  best_reward: number;        // what the best card would have given at that moment
  was_optimal: boolean;       // reward >= best_reward - 0.005
  created_at: string;
  channel: "manual" | "ble" | "sbp_qr"; // "manual" = POST /api/payments, "ble" = Bluetooth payment, "sbp_qr" = legacy rows only
  mcc: string | null;             // merchant category code (Bluetooth payments only)
  operation_id: string | null;    // NSPK operation id (Bluetooth payments only)
}
```

## Ranking algorithm
For each active card:
1. `rate` = category rate if card has one for the category, else `base_rate`.
2. `reward_uncapped = amount * rate / 100 * point_value`.
3. If `monthly_cap` set: `cap_remaining = max(0, monthly_cap - sum(reward of this card's transactions in current calendar month (UTC)))`; `reward = min(reward_uncapped, cap_remaining)`.
4. Sort by `reward` desc, then `rate` desc, then `cap_remaining` (null = infinity) desc, then `id` asc.
All rewards rounded to 2 decimals.

## Endpoints

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | /api/health | — | `{"status":"ok"}` |
| GET | /api/categories | — | `{id,name,icon}[]` |
| GET | /api/merchants | — | `{name, category}[]` (~20 demo merchants: Пятёрочка, Перекрёсток, Яндекс Такси, Ozon, Wildberries, Шоколадница, Лукойл, М.Видео, Аптека 36.6, Кинопоиск …) |
| GET | /api/cards | — | `Card[]` (ordered by id) |
| POST | /api/cards | CardInput | 201 `Card` |
| GET | /api/cards/{id} | — | `Card` / 404 |
| PUT | /api/cards/{id} | CardInput (full replace) | `Card` / 404 |
| DELETE | /api/cards/{id} | — | 204 / 404 (transactions keep snapshot, card_id set null) |
| POST | /api/recommend | `{amount: number (0<a<=10_000_000), category: string}` | `Recommendation` (422 on unknown category) |
| POST | /api/payments | `{amount, category, merchant: string (1..60), card_id?: number}` | 201 `{transaction: Transaction, recommendation: Recommendation}`. If `card_id` omitted → best card. 409 if no active cards; 404 if card_id unknown; 422 if card inactive. |
| GET | /api/transactions | `?limit=50` (1..200) | `Transaction[]` newest first |
| GET | /api/stats | — | `{month_spent, month_reward, month_missed (sum best_reward-reward), optimal_share (0..1, 1 if no tx), by_card: {card_id, card_name, spent, reward}[], by_category: {category, spent, reward}[]}` — current calendar month |
| POST | /api/demo/reset | — | `{"status":"ok"}` — wipes DB, re-seeds 4 demo cards + ~8 demo transactions |

On first startup with an empty DB the demo seed is applied automatically.

Bluetooth payments (`GET /api/ble/nearby`, `POST /api/ble/pay`) are specified in `BLE_PAY.md`.
