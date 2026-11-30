"use client";

import Link from "next/link";
import { BankCardVisual, CardThumb } from "@/components/BankCard";
import { CardsIcon, CheckIcon, PlusIcon, SparkleIcon } from "@/components/icons";
import { btn, EmptyState, Money } from "@/components/ui";
import { formatRate, formatUnits } from "@/lib/format";
import type { CardOption } from "@/lib/types";

/* Card choice blocks shared by the manual payment page and the Bluetooth payment sheet. */

export function NoCards() {
  return (
    <EmptyState
      icon={<CardsIcon size={26} />}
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
      <p className="mt-3 rounded-xl bg-warning-soft px-3 py-2.5 text-[13px] font-medium text-warning">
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
      className={`rounded-surface bg-surface p-4 shadow-soft transition-shadow ${
        isSelected ? "ring-2 ring-primary" : "ring-1 ring-line"
      }`}
    >
      <div className="flex min-h-11 items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-[12px] font-semibold text-success">
          <SparkleIcon size={14} strokeWidth={2.2} />
          {label}
        </span>
        {!isSelected ? (
          <button type="button" onClick={onSelect} className={`${btn.ghost} -mr-2`}>
            Выбрать
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-accent">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-fg">
              <CheckIcon size={13} strokeWidth={3} />
            </span>
            Выбрана
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-4">
        <div className="w-[40%] max-w-[170px] shrink-0">
          <BankCardVisual {...option.card} size="sm" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-semibold tracking-[-0.01em]">{option.card.name}</p>
          <p className="truncate text-[13px] text-muted">
            {option.card.bank} •• {option.card.last4}
          </p>
          <p className="display mt-2.5 text-[28px] leading-none font-bold text-success">
            <Money value={option.reward} sign="+" forceDecimals />
          </p>
          <p className="mt-1.5 text-[13px] font-medium text-muted">
            <span className="num">{formatRate(option.rate)}</span>
            {units ? ` · ≈ ${units}` : ""}
          </p>
        </div>
      </div>
      <p className="mt-3.5 border-t border-line pt-3 text-[14px] leading-snug text-fg/80">{option.explanation}</p>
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
      className={`flex min-h-[64px] w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left shadow-soft transition-colors ${
        selected ? "ring-2 ring-primary" : "ring-1 ring-line hover:bg-surface-2"
      }`}
    >
      <CardThumb color={option.card.color} payment_system={option.card.payment_system} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">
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
        className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${
          selected ? "bg-primary text-primary-fg" : "ring-2 ring-line-strong ring-inset"
        }`}
        aria-hidden="true"
      >
        {selected ? <CheckIcon size={14} strokeWidth={3} /> : null}
      </span>
    </button>
  );
}
