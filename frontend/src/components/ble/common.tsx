import { CARD_COLORS, cardColorClass } from "@/components/BankCard";
import { BluetoothIcon } from "@/components/icons";
import type { BleMerchant, NearbyInvoice } from "@/lib/types";

/** Below this the countdown is highlighted as a warning. */
export const EXPIRY_WARNING_MS = 60_000;

/**
 * Milliseconds left until the bill expires (may be negative), or null when unknown
 * (SSR / unparsable date): an unknown deadline never blocks payment — the bank has the final say.
 */
export function remainingMs(invoice: NearbyInvoice, now: number | null): number | null {
  if (now === null) return null;
  const deadline = Date.parse(invoice.expires_at);
  return Number.isNaN(deadline) ? null : deadline - now;
}

/** `Москва, ул. Тверская, 12` */
export function merchantAddress(merchant: BleMerchant): string {
  return [merchant.city, merchant.address].filter((part) => part && part.trim()).join(", ");
}

function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return cardColorClass(CARD_COLORS[h % CARD_COLORS.length]);
}

/** Merchant initial on a stable gradient derived from the name. Decorative. */
export function MerchantAvatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  const dims =
    size === "sm"
      ? "h-11 w-11 rounded-[14px] text-lg"
      : size === "lg"
        ? "h-16 w-16 rounded-[20px] text-[28px]"
        : "h-14 w-14 rounded-2xl text-2xl";
  return (
    <span
      className={`flex shrink-0 items-center justify-center font-bold shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14),0_6px_16px_-8px_rgba(0,0,0,0.45)] ${dims} ${avatarColor(name)}`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

/** Pulsing "radar" around a Bluetooth icon. Decorative; static rings with prefers-reduced-motion. */
export function BleRadar({ size = "lg" }: { size?: "sm" | "lg" }) {
  const box = size === "lg" ? "h-56 w-56" : "h-12 w-12";
  const core = size === "lg" ? "inset-[34%]" : "inset-[18%]";
  return (
    <span className={`relative inline-block shrink-0 ${box}`} aria-hidden="true">
      {/* The three rings must stay the first children: delays are set via :nth-child. */}
      <span className="ble-ring absolute inset-0 rounded-full border border-primary/30 bg-primary/10" />
      <span className="ble-ring absolute inset-0 rounded-full border border-primary/30 bg-primary/10" />
      <span className="ble-ring absolute inset-0 rounded-full border border-primary/30 bg-primary/10" />
      <span
        className={`ble-core absolute flex items-center justify-center rounded-full bg-primary text-primary-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_12px_28px_-10px_var(--primary)] ${core}`}
      >
        <BluetoothIcon size={size === "lg" ? 34 : 16} strokeWidth={2.2} />
      </span>
    </span>
  );
}

/** Label / value row of a `<dl>` (bill details, receipt). */
export function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={`min-w-0 text-right font-semibold break-words ${mono ? "num" : ""}`}>{value}</dd>
    </div>
  );
}
