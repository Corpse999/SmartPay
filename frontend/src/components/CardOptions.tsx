"use client";

import Link from "next/link";
import { BankCardVisual, CardThumb } from "@/components/BankCard";
import { CheckIcon, PlusIcon, SparkleIcon } from "@/components/icons";
import { btn, EmptyState, Money } from "@/components/ui";
import { formatRate, formatUnits } from "@/lib/format";
import type { CardOption } from "@/lib/types";

/* Card choice blocks shared by the manual payment page and the Bluetooth payment sheet. */

export function NoCards() {
  return (
    <EmptyState
      icon="💳"
      title="Нет активных карт"
      text="Чтобы оплатить, добавьте хотя бы одну активную карту."
      action={
        <Link href="/cards/new" className={btn.primary}>
          <PlusIcon size={20} />
          Добавить карту
        </Link>
      }
    />
  );
}

export function CapNote({ option }: { option: CardOption }) {
  if (option.capped) {
    return (
      <p className="mt-3 rounded-xl bg-warning-soft px-3 py-2 text-[13px] font-medium text-warning">
        Лимит вознаграждения: начислится <Money value={option.reward} forceDecimals /> вместо{" "}
        <Money value={option.reward_uncapped} forceDecimals />
      </p>
    );
  }
  if (option.cap_remaining !== null) {
    return (
      <p className="mt-2 text-[13px] text-muted">
        Остаток лимита в этом месяце: <Money value={option.cap_remaining} forceDecimals />
      </p>
    );
  }
  return null;
}

export function BestCard({
  option,
  isSelected,
  onSelect,
  label = "Лучшая карта",
}: {
  option: CardOption;
  isSelected: boolean;
  onSelect: () => void;
  /** Badge text above the card. */
  label?: string;
}) {
  const units = formatUnits(option.reward, option.card.reward_type, option.card.point_value);
  return (
    <div
      className={`rounded-surface bg-surface p-4 shadow-soft ring-1 transition-shadow ${
        isSelected ? "ring-2 ring-primary" : "ring-line"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1 text-xs font-bold tracking-wide text-success uppercase">
          <SparkleIcon size={14} />
          {label}
        </span>
        {!isSelected ? (
          <button type="button" onClick={onSelect} className={btn.ghost}>
            Выбрать
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-accent">
            <CheckIcon size={18} /> Выбрана
          </span>
        )}
      </div>
      <div className="mt-3 flex gap-4">
        <div className="w-[42%] max-w-[180px] shrink-0">
          <BankCardVisual {...option.card} size="sm" />
        </div>
        <div className="min-w-0 flex-1 py-0.5">
          <p className="truncate font-semibold">{option.card.name}</p>
          <p className="truncate text-[13px] text-muted">
            {option.card.bank} •• {option.card.last4}
          </p>
          <p className="mt-2 text-[28px] leading-none font-bold tracking-tight text-success">
            <Money value={option.reward} sign="+" forceDecimals />
          </p>
          <p className="mt-1 text-[13px] font-medium text-muted">
            <span className="num">{formatRate(option.rate)}</span>
            {units ? ` · ≈ ${units}` : ""}
          </p>
        </div>
      </div>
      <p className="mt-3 text-sm text-fg/85">{option.explanation}</p>
      <CapNote option={option} />
    </div>
  );
}

export function OptionRow({
  option,
  best,
  selected,
  onSelect,
}: {
  option: CardOption;
  best: CardOption;
  selected: boolean;
  onSelect: () => void;
}) {
  const diff = Math.max(0, Math.round((best.reward - option.reward) * 100) / 100);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left ring-1 transition-colors ${
        selected ? "ring-2 ring-primary" : "ring-line hover:bg-surface-2"
      }`}
    >
      <CardThumb color={option.card.color} payment_system={option.card.payment_system} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">
          {option.card.name} <span className="text-muted">•• {option.card.last4}</span>
        </span>
        <span className="block truncate text-[13px] text-muted">
          <span className="num">{formatRate(option.rate)}</span> · {option.explanation}
        </span>
        {option.capped ? (
          <span className="mt-0.5 block text-[12px] font-medium text-warning">Упирается в лимит</span>
        ) : null}
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-semibold text-success">
          <Money value={option.reward} sign="+" forceDecimals />
        </span>
        <span className={`block text-[12px] font-medium ${diff > 0 ? "text-warning" : "text-muted"}`}>
          {diff > 0 ? (
            <>
              на <Money value={diff} forceDecimals /> меньше
            </>
          ) : (
            "столько же"
          )}
        </span>
      </span>
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-2 ${
          selected ? "bg-primary text-primary-fg ring-primary" : "ring-line-strong"
        }`}
        aria-hidden="true"
      >
        {selected ? <CheckIcon size={14} strokeWidth={3} /> : null}
      </span>
    </button>
  );
}
