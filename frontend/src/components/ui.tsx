"use client";

import Link from "next/link";
import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { errorMessage } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { AlertIcon, BluetoothIcon, ChevronLeftIcon, RefreshIcon } from "./icons";

/* ---------- Buttons ---------- */

export const btn = {
  primary:
    "inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-[16px] font-semibold tracking-[-0.01em] text-primary-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_8px_20px_-10px_var(--primary)] transition-[background-color,transform] hover:bg-primary-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:active:scale-100",
  secondary:
    "inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-surface-2 px-5 text-[16px] font-semibold tracking-[-0.01em] text-fg ring-1 ring-line transition-[background-color,transform] hover:bg-surface-3 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50",
  danger:
    "inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-danger px-5 text-[16px] font-semibold text-white transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#1a0b0a]",
  ghost:
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-[15px] font-semibold text-accent transition-colors hover:bg-accent-soft",
};

/** Round 44px icon button on a surface (back, add). */
export const iconBtn =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-fg shadow-soft ring-1 ring-line transition-[background-color,transform] hover:bg-surface-2 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40";

/** Text link in section headers («Все», «История»). */
export const sectionLink =
  "-mr-2 inline-flex min-h-11 items-center gap-0.5 rounded-xl px-2 text-[15px] font-semibold text-accent transition-colors hover:bg-accent-soft";

/* ---------- Layout ---------- */

export function PageHeader({
  title,
  subtitle,
  backHref,
  action,
}: {
  title: string;
  subtitle?: string;
  backHref?: string;
  action?: ReactNode;
}) {
  return (
    <header className="pt-1 pb-5">
      {backHref ? (
        <div className="mb-3 flex min-h-11 items-center justify-between gap-2">
          <Link href={backHref} className={iconBtn} aria-label="Назад">
            <ChevronLeftIcon size={22} />
          </Link>
          {action}
        </div>
      ) : null}
      {/* Without a back button the action sits on the title row, so it doesn't push the title down. */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display text-[32px] leading-[1.1] font-bold">{title}</h1>
          {subtitle ? <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p> : null}
        </div>
        {!backHref && action ? <div className="shrink-0">{action}</div> : null}
      </div>
    </header>
  );
}

export function Section({
  title,
  action,
  children,
  className = "",
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`mt-8 ${className}`}>
      {title || action ? (
        <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
          {title ? <h2 className="display text-[20px] leading-tight font-bold">{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-surface bg-surface shadow-soft ring-1 ring-line ${className}`}>{children}</div>;
}

const TILE_TONES = {
  accent: "bg-accent-soft text-accent",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-surface-2 text-muted",
} as const;

/** Leading icon tile for list rows and empty / error states. Decorative. */
export function IconTile({
  children,
  tone = "accent",
  size = "md",
  className = "",
}: {
  children: ReactNode;
  tone?: keyof typeof TILE_TONES;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const dims =
    size === "lg" ? "h-14 w-14 rounded-2xl" : size === "sm" ? "h-9 w-9 rounded-xl" : "h-11 w-11 rounded-[14px]";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center ${dims} ${TILE_TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/* ---------- Data display ---------- */

export function Money({
  value,
  sign,
  className = "",
  forceDecimals,
}: {
  value: number;
  sign?: "+" | "-";
  className?: string;
  forceDecimals?: boolean;
}) {
  return (
    <span className={`num whitespace-nowrap ${className}`}>
      {sign === "+" ? "+" : sign === "-" ? "−" : ""}
      {formatMoney(value, { forceDecimals })}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-xl ${className}`} aria-hidden="true" />;
}

export function LoadingBlock({ label = "Загрузка…", children }: { label?: string; children: ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  title = "Не удалось загрузить данные",
  compact,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-center rounded-surface bg-surface text-center shadow-soft ring-1 ring-line ${
        compact ? "gap-2.5 px-4 py-5" : "gap-3.5 px-6 py-9"
      }`}
    >
      <IconTile tone="danger" size={compact ? "md" : "lg"}>
        <AlertIcon size={compact ? 21 : 26} />
      </IconTile>
      <div className="max-w-[320px]">
        <p className="text-[16px] font-semibold">{title}</p>
        <p className="mt-1 text-sm whitespace-pre-line text-muted">{errorMessage(error)}</p>
      </div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className={`${btn.secondary} min-h-11 px-4 text-[15px]`}>
          <RefreshIcon size={18} />
          Повторить
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-surface bg-surface px-6 py-10 text-center shadow-soft ring-1 ring-line">
      <IconTile size="lg">{icon}</IconTile>
      <div className="max-w-[300px]">
        <p className="text-[17px] font-semibold">{title}</p>
        {text ? <p className="mt-1.5 text-[15px] leading-snug text-muted">{text}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex gap-3 rounded-2xl bg-danger-soft px-4 py-3.5 text-sm font-medium text-danger">
      <AlertIcon size={20} className="mt-px shrink-0" />
      <p className="whitespace-pre-line">{errorMessage(error)}</p>
    </div>
  );
}

/* ---------- Controls ---------- */

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** Extra classes for the label text (e.g. a brand typeface). */
  labelClassName?: string;
}

/** Radiogroup-style segmented control with arrow-key navigation. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "",
  stacked = false,
}: {
  label: string;
  options: SegmentOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  className?: string;
  /** Icon above the label instead of beside it (for narrow segments with logos). */
  stacked?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (index + 1) % options.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (index - 1 + options.length) % options.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    else return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`flex gap-0.5 rounded-[14px] bg-surface-3/70 p-[3px] dark:bg-surface-2 ${className}`}
    >
      {options.map((o, i) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={i === activeIndex ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`flex min-w-0 flex-1 items-center justify-center rounded-[11px] px-2 text-[14px] font-semibold transition-[background-color,color,box-shadow] ${
              stacked ? "min-h-[64px] flex-col gap-1.5 py-2" : "min-h-11 gap-1.5"
            } ${
              selected
                ? "bg-surface text-fg shadow-[0_1px_2px_rgba(0,0,0,0.08),0_2px_8px_-2px_rgba(0,0,0,0.1)] dark:bg-surface-3"
                : "text-muted hover:text-fg"
            }`}
          >
            {o.icon}
            <span className={`max-w-full truncate ${o.labelClassName ?? ""}`}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div>
        <p id={`${id}-l`} className="text-[16px] font-medium">
          {label}
        </p>
        {description ? (
          <p id={`${id}-d`} className="text-sm text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {/* The ::before extends the hit area to 45px tall without changing the visual size. */}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={description ? `${id}-d` : undefined}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full p-[2px] transition-colors before:absolute before:inset-x-0 before:-inset-y-[7px] ${
          checked ? "bg-success" : "bg-surface-3 dark:bg-[#3a3d45]"
        }`}
      >
        <span
          className={`h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.2),0_0_0_0.5px_rgba(0,0,0,0.05)] transition-transform ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

/** In-page confirmation block (replacement for window.confirm). */
export function InlineConfirm({
  title,
  text,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  error,
}: {
  title: string;
  text?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  error?: unknown;
}) {
  return (
    <div role="alertdialog" aria-label={title} className="animate-fade-up rounded-surface bg-danger-soft p-4">
      <p className="text-[16px] font-semibold text-danger">{title}</p>
      {text ? <p className="mt-1 text-sm text-fg/80">{text}</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm whitespace-pre-line text-danger">
          {errorMessage(error)}
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancel} className={`${btn.secondary} bg-surface`} disabled={busy} autoFocus>
          Отмена
        </button>
        <button type="button" onClick={onConfirm} className={btn.danger} disabled={busy} aria-busy={busy}>
          {busy ? "Подождите…" : confirmLabel}
        </button>
      </div>
    </div>
  );
}

/* ---------- Small pieces ---------- */

/** Inline loading spinner (decorative; pair it with text or aria-busy). */
export function Spinner({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

/** «СБП» badge for legacy history records paid via the Faster Payments System QR. */
export function SbpBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md bg-surface-2 px-1.5 py-[3px] text-[11px] leading-none font-semibold tracking-wide text-muted ring-1 ring-line ${className}`}
      title="Система быстрых платежей"
    >
      <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true" focusable="false">
        <path d="M1 1l4 2.5v5L1 11z" fill="#5b57a2" />
        <path d="M5 3.5 11 1 7 6z" fill="#d90751" />
        <path d="M5 8.5 11 11 7 6z" fill="#fab619" />
        <path d="M5 3.5v5L7 6z" fill="#1d9ad7" />
      </svg>
      СБП
    </span>
  );
}

/** Bluetooth badge for payments made at a terminal nearby. `showLabel` adds the visible «Bluetooth» text. */
export function BleBadge({ className = "", showLabel = false }: { className?: string; showLabel?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md bg-accent-soft px-1.5 py-[3px] text-[11px] leading-none font-semibold tracking-wide text-accent ${className}`}
      title="Оплата по Bluetooth"
    >
      <BluetoothIcon size={12} strokeWidth={2.4} />
      {showLabel ? "Bluetooth" : <span className="sr-only">Bluetooth</span>}
    </span>
  );
}
