import type { RewardType } from "./types";

const moneyFmt = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const moneyWholeFmt = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const numberFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const pctFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

/** `1 234,56 ₽`; whole numbers drop the kopecks: `1 234 ₽`. */
export function formatMoney(value: number, opts: { forceDecimals?: boolean } = {}): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  const whole = Number.isInteger(rounded);
  return (whole && !opts.forceDecimals ? moneyWholeFmt : moneyFmt).format(rounded);
}

export function formatNumber(value: number): string {
  return numberFmt.format(value);
}

/** `5 %` style percent from a 0..100 value. */
export function formatRate(rate: number): string {
  return `${pctFmt.format(rate)}%`;
}

/** `87 %` from a 0..1 share. */
export function formatShare(share: number): string {
  return `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;
}

/**
 * Parse user-entered decimal: accepts comma or dot, spaces (incl. NBSP).
 * Returns NaN for empty/invalid input.
 */
export function parseDecimal(raw: string): number {
  const cleaned = raw.replace(/[\s ]/g, "").replace(",", ".");
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === "" || cleaned === ".") return NaN;
  return Number(cleaned);
}

/** Keep only digits and a single decimal separator (comma), max 2 decimals. */
export function sanitizeAmountInput(raw: string): string {
  let s = raw.replace(/[\s ]/g, "").replace(/\./g, ",").replace(/[^\d,]/g, "");
  const first = s.indexOf(",");
  if (first !== -1) {
    s = s.slice(0, first + 1) + s.slice(first + 1).replace(/,/g, "");
    const [int, frac] = s.split(",");
    s = `${int},${frac.slice(0, 2)}`;
  }
  // strip leading zeros like "007" -> "7" but keep "0,5"
  s = s.replace(/^0+(?=\d)/, "");
  return s.slice(0, 12);
}

export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export const REWARD_TYPE_LABEL: Record<RewardType, string> = {
  cashback: "Кэшбэк",
  points: "Баллы",
  miles: "Мили",
};

/** "≈ 120 баллов" for points/miles rewards (reward is in RUB). */
export function formatUnits(rewardRub: number, type: RewardType, pointValue: number): string | null {
  if (type === "cashback" || !(pointValue > 0)) return null;
  const units = Math.round((rewardRub / pointValue) * 100) / 100;
  const n = Math.floor(units);
  const word =
    type === "points" ? plural(n, "балл", "балла", "баллов") : plural(n, "миля", "мили", "миль");
  return `${formatNumber(units)} ${Number.isInteger(units) ? word : type === "points" ? "балла" : "мили"}`;
}

const timeFmt = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
const dayYearFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const weekdayFmt = new Intl.DateTimeFormat("ru-RU", { weekday: "long" });

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : timeFmt.format(d);
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** "Сегодня" / "Вчера" / "12 ноября, среда" relative to `now`. */
export function formatDayLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Без даты";
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diff === 0) return "Сегодня";
  if (diff === 1) return "Вчера";
  const base = d.getFullYear() === now.getFullYear() ? dayFmt.format(d) : dayYearFmt.format(d);
  return diff > 1 && diff < 7 ? `${base}, ${weekdayFmt.format(d)}` : base;
}

export function formatShortDate(iso: string, now: Date): string {
  const label = formatDayLabel(iso, now);
  const time = formatTime(iso);
  return time ? `${label}, ${time}` : label;
}

const dateTimeFmt = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** `30 ноября 2026 г. в 12:00` (local time); empty string for an invalid date. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dateTimeFmt.format(d);
}

/** Countdown `m:ss` for a non-negative duration in ms (rounded up, so «0:00» only when time is out). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
