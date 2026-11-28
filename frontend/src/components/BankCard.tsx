import type { PaymentSystem, RewardType } from "@/lib/types";
import { REWARD_TYPE_LABEL } from "@/lib/format";

export const CARD_COLORS = ["graphite", "ocean", "violet", "emerald", "sunset", "rose", "gold"] as const;

export const CARD_COLOR_LABELS: Record<(typeof CARD_COLORS)[number], string> = {
  graphite: "Графит",
  ocean: "Океан",
  violet: "Фиолетовый",
  emerald: "Изумруд",
  sunset: "Закат",
  rose: "Роза",
  gold: "Золото",
};

export const PAYMENT_SYSTEM_LABELS: Record<PaymentSystem, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  mir: "Мир",
  unionpay: "UnionPay",
};

export function cardColorClass(color: string): string {
  return (CARD_COLORS as readonly string[]).includes(color) ? `card-${color}` : "card-graphite";
}

export function PaymentMark({ system, className = "" }: { system: PaymentSystem; className?: string }) {
  switch (system) {
    case "mastercard":
      return (
        <svg viewBox="0 0 40 24" className={className} role="img" aria-label="Mastercard">
          <circle cx="14" cy="12" r="10" fill="#eb001b" />
          <circle cx="26" cy="12" r="10" fill="#f79e1b" />
          <path d="M20 4a10 10 0 0 1 0 16 10 10 0 0 1 0-16Z" fill="#ff5f00" />
        </svg>
      );
    case "visa":
      return (
        <span className={`font-black italic tracking-tight text-white ${className}`} aria-label="Visa" role="img">
          VISA
        </span>
      );
    case "mir":
      return (
        <span className={`font-black italic tracking-wide text-white ${className}`} aria-label="Мир" role="img">
          МИР
        </span>
      );
    case "unionpay":
      return (
        <svg viewBox="0 0 40 24" className={className} role="img" aria-label="UnionPay">
          <path d="M6 2h10l-5 20H1Z" fill="#e21836" />
          <path d="M15 2h10l-5 20H10Z" fill="#00447c" />
          <path d="M24 2h12l-5 20H19Z" fill="#007b84" />
        </svg>
      );
    default:
      return null;
  }
}

function Chip() {
  return (
    <svg viewBox="0 0 40 30" className="h-7 w-9" aria-hidden="true">
      <defs>
        <linearGradient id="chipg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f3dc9c" />
          <stop offset="1" stopColor="#c49a45" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="39" height="29" rx="6" fill="url(#chipg)" />
      <path
        d="M0.5 10.5h12M0.5 19.5h12M27.5 10.5h12M27.5 19.5h12M12.5 0.5v29M27.5 0.5v29M12.5 15h15"
        stroke="#9a7430"
        strokeOpacity="0.55"
        fill="none"
      />
    </svg>
  );
}

export interface BankCardVisualProps {
  name: string;
  bank: string;
  last4: string;
  payment_system: PaymentSystem;
  color: string;
  reward_type?: RewardType;
  is_active?: boolean;
  /** Text in the top-right badge, e.g. "до 5%". */
  badge?: string;
  size?: "lg" | "md" | "sm";
  className?: string;
}

/** Realistic bank card visual. Decorative: callers provide accessible labels. */
export function BankCardVisual({
  name,
  bank,
  last4,
  payment_system,
  color,
  reward_type,
  is_active = true,
  badge,
  size = "lg",
  className = "",
}: BankCardVisualProps) {
  const lg = size === "lg";
  const sm = size === "sm";
  return (
    <div
      className={`relative isolate aspect-[1.586] w-full overflow-hidden rounded-card text-white shadow-card ${cardColorClass(color)} ${
        is_active ? "" : "grayscale-[0.85] opacity-70"
      } ${className}`}
    >
      <div className="card-sheen pointer-events-none absolute inset-0" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -right-16 -bottom-20 h-56 w-56 rounded-full border border-white/10"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -right-6 -bottom-28 h-56 w-56 rounded-full border border-white/10"
        aria-hidden="true"
      />
      <div className={`relative flex h-full flex-col justify-between ${lg ? "p-5" : sm ? "p-3" : "p-4"}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p
              className={`truncate font-semibold tracking-tight drop-shadow-sm ${lg ? "text-[15px]" : sm ? "text-[13px]" : "text-sm"}`}
            >
              {bank || "Банк"}
            </p>
            {sm ? null : (
              <p className={`truncate text-white/80 ${lg ? "text-[13px]" : "text-xs"}`}>{name || "Название карты"}</p>
            )}
          </div>
          {!sm && (badge || reward_type || !is_active) ? (
            <span className="shrink-0 rounded-full bg-white/18 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm ring-1 ring-white/20">
              {!is_active ? "Неактивна" : badge ?? (reward_type ? REWARD_TYPE_LABEL[reward_type] : "")}
            </span>
          ) : null}
        </div>
        <div className={sm ? "hidden" : ""}>
          <Chip />
        </div>
        <div className="flex items-end justify-between gap-3">
          <p
            className={`num font-medium drop-shadow-sm ${lg ? "text-lg tracking-[0.18em]" : sm ? "text-[13px] tracking-[0.12em]" : "text-[15px] tracking-[0.18em]"}`}
          >
            <span aria-hidden="true">••••</span> {last4 || "0000"}
          </p>
          <PaymentMark system={payment_system} className={lg ? "h-7 text-xl" : sm ? "h-5 text-sm" : "h-6 text-lg"} />
        </div>
      </div>
    </div>
  );
}

/** Small card thumbnail for list rows. */
export function CardThumb({ color, payment_system, className = "" }: { color: string; payment_system?: PaymentSystem; className?: string }) {
  return (
    <span
      className={`relative inline-flex h-9 w-14 shrink-0 items-end justify-end overflow-hidden rounded-[8px] p-1 shadow-soft ${cardColorClass(
        color,
      )} ${className}`}
      aria-hidden="true"
    >
      {payment_system ? <PaymentMark system={payment_system} className="h-3.5 text-[9px]" /> : null}
    </span>
  );
}
