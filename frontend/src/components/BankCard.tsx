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

/*
 * Payment network marks, drawn as vector shapes (no text glyphs, no gradient ids — the same SVG may be
 * rendered many times, including inside routes hidden by Activity). Visa and Мир use currentColor so they
 * follow the card's print colour; Mastercard and UnionPay keep their own colours.
 * Sizing: set the height via className, the width follows the viewBox.
 */
export function PaymentMark({ system, className = "" }: { system: PaymentSystem; className?: string }) {
  switch (system) {
    case "mastercard":
      return (
        <svg viewBox="0 0 38 24" className={`w-auto ${className}`} role="img" aria-label="Mastercard">
          <circle cx="12" cy="12" r="11" fill="#eb001b" />
          <circle cx="26" cy="12" r="11" fill="#f79e1b" />
          <path d="M19 3.515A11 11 0 0 1 19 20.485 11 11 0 0 1 19 3.515Z" fill="#ff5f00" />
        </svg>
      );
    case "visa":
      return (
        <svg viewBox="0 0 84 26" className={`w-auto ${className}`} role="img" aria-label="Visa" fill="currentColor">
          <g transform="translate(4.8 0) skewX(-11)">
            <path d="M0 2h6.6l4.6 15.4L18.2 2h6.4L14.1 24H8.2Z" />
            <path d="M27.2 2h6v22h-6Z" />
            <path
              d="M53 6.6c-2.4-3-7.2-3.8-10.2-2.8-3.6 1.2-4 5.4-.6 7.3l5.6 3.1c3.4 1.9 3 6.6-1 7.9-3.4 1.1-8 0-10-2.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="5.2"
            />
            <path
              fillRule="evenodd"
              d="M55 24 64.6 2h6.4L78 24h-6.1l-1.2-4.4h-7l-2 4.4Zm10.2-9.2h4.4l-1.9-7Z"
            />
          </g>
        </svg>
      );
    case "mir":
      return (
        <svg viewBox="0 0 70 26" className={`w-auto ${className}`} role="img" aria-label="Мир" fill="currentColor">
          <path d="M0 24V2h7l4 11 4-11h7v22h-5.5V11l-3.5 10h-4L5.5 11v13Z" />
          <path d="M25 24V2h5.5v12L38 2h6v22h-5.5V12L31 24Z" />
          <path
            fillRule="evenodd"
            d="M47 24V2h12c6 0 9 3 9 7.5S65 17 59 17h-6.5v7Zm5.5-17v5h6c3 0 4-1 4-2.5S61.5 7 58.5 7Z"
          />
        </svg>
      );
    case "unionpay":
      return (
        <svg viewBox="0 0 44 28" className={`w-auto ${className}`} role="img" aria-label="UnionPay">
          <g transform="translate(6.5 0) skewX(-14)">
            <rect x="0" y="0.5" width="14" height="27" rx="2.6" fill="#e21836" />
            <rect x="11" y="0.5" width="14" height="27" rx="2.6" fill="#00447c" />
            <rect x="22" y="0.5" width="14" height="27" rx="2.6" fill="#007b84" />
          </g>
        </svg>
      );
    default:
      return null;
  }
}

/** EMV contact chip: gold plate (CSS) + contact segmentation (SVG). Decorative. */
function EmvChip({ className = "" }: { className?: string }) {
  return (
    <span className={`emv-chip relative block overflow-hidden rounded-[22%/28%] ${className}`} aria-hidden="true">
      <svg viewBox="0 0 40 30" className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
        <g fill="none" stroke="#6f4f16" strokeOpacity="0.55" strokeWidth="0.9">
          <path d="M0 10.5h11M0 19.5h11M29 10.5h11M29 19.5h11M11 0v30M29 0v30M11 15h4M25 15h4" />
          <rect x="15" y="6" width="10" height="18" rx="3.6" />
        </g>
        <path d="M15.5 7.5h9" stroke="#fff" strokeOpacity="0.35" strokeWidth="0.8" />
      </svg>
    </span>
  );
}

/** EMV contactless indicator. Decorative. */
function ContactlessMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.4 10.6a2 2 0 0 1 0 2.8M6.6 8.5a5 5 0 0 1 0 7M9.8 6a8.5 8.5 0 0 1 0 12M13 3.5a12 12 0 0 1 0 17" />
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

/**
 * Physical-looking bank card (ISO/IEC 7810 ID-1 proportions and corner radius). Every dimension is in
 * container units (cqw = 1% of the card width), so the same layout scales from a list thumbnail to the hero.
 * Decorative: callers provide accessible labels.
 */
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
  const sm = size === "sm";
  const pill = !is_active ? "Неактивна" : (badge ?? (reward_type ? REWARD_TYPE_LABEL[reward_type] : ""));
  const digits = last4 || "0000";
  return (
    <div
      className={`bank-card w-full ${cardColorClass(color)} ${is_active ? "" : "bank-card-inactive"} ${className}`}
    >
      <div className="relative z-[1] flex h-full flex-col justify-between px-[6.4cqw] pt-[5.6cqw] pb-[5.2cqw]">
        {/* Bank wordmark + badge */}
        <div className="flex items-start justify-between gap-[3cqw]">
          <p
            className={`display min-w-0 truncate leading-none font-extrabold tracking-[-0.035em] ${
              sm ? "text-[max(11px,8cqw)]" : "text-[max(13px,5.6cqw)]"
            }`}
          >
            {bank || "Банк"}
          </p>
          {!sm && pill ? (
            <span className="-mt-[0.6cqw] shrink-0 rounded-full bg-[color-mix(in_srgb,var(--card-ink)_16%,transparent)] px-[2.6cqw] py-[1cqw] text-[max(10px,3.2cqw)] leading-tight font-semibold ring-1 ring-[color-mix(in_srgb,var(--card-ink)_22%,transparent)] backdrop-blur-sm">
              {pill}
            </span>
          ) : null}
        </div>

        {/* Chip + contactless */}
        <div className="flex items-center gap-[2.6cqw]">
          <EmvChip className="h-[10.4cqw] w-[13.6cqw]" />
          {!sm ? <ContactlessMark className="h-[6.6cqw] w-auto opacity-80" /> : null}
        </div>

        {/* Embossed PAN on its own row (as on a real card), then product name + network mark */}
        {sm ? (
          <div className="flex items-end justify-between gap-[3cqw]">
            <p className="card-emboss text-[max(11px,8.4cqw)] leading-none tracking-[0.06em] whitespace-nowrap">
              <span aria-hidden="true">••</span> {digits}
            </p>
            <PaymentMark system={payment_system} className="h-[13cqw] shrink-0" />
          </div>
        ) : (
          <div>
            <p className="card-emboss flex justify-between text-[max(11px,5.2cqw)] leading-none tracking-[0.08em] whitespace-nowrap">
              <span aria-hidden="true">••••</span>
              <span aria-hidden="true">••••</span>
              <span aria-hidden="true">••••</span>
              <span>{digits}</span>
            </p>
            <div className="mt-[3cqw] flex items-end justify-between gap-[3cqw]">
              <p className="min-w-0 truncate pb-[0.6cqw] text-[max(10px,3.3cqw)] leading-none font-semibold tracking-[0.12em] text-(--card-ink-muted) uppercase">
                {name || "Название карты"}
              </p>
              <PaymentMark
                system={payment_system}
                className={`-mb-[0.6cqw] shrink-0 ${payment_system === "mastercard" ? "h-[9.6cqw]" : "h-[6.4cqw]"}`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Small card thumbnail for list rows. Decorative. */
export function CardThumb({
  color,
  payment_system,
  className = "",
}: {
  color: string;
  payment_system?: PaymentSystem;
  className?: string;
}) {
  return (
    <span
      className={`relative inline-flex h-9 w-[57px] shrink-0 flex-col justify-between overflow-hidden rounded-[5px] px-1.5 py-1 shadow-[0_1px_2px_rgba(0,0,0,0.18),inset_0_0_0_1px_rgba(255,255,255,0.12),inset_0_1px_0_rgba(255,255,255,0.22)] ${cardColorClass(
        color,
      )} ${className}`}
      aria-hidden="true"
    >
      <span className="emv-chip mt-1 block h-[9px] w-3 rounded-[2.5px]" />
      {payment_system ? (
        <span className="flex justify-end">
          <PaymentMark system={payment_system} className={payment_system === "mastercard" ? "h-3" : "h-2"} />
        </span>
      ) : null}
    </span>
  );
}
