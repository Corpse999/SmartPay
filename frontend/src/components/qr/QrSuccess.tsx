"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { CheckIcon, QrIcon } from "@/components/icons";
import { btn, Money, SbpBadge, Surface } from "@/components/ui";
import { getCategory } from "@/lib/categories";
import { formatUnits } from "@/lib/format";
import type { PaymentResult, QrResolve } from "@/lib/types";

export function QrSuccess({
  qr,
  result,
  overridden,
  onNew,
}: {
  qr: QrResolve;
  result: PaymentResult;
  overridden: boolean;
  onNew: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  const { transaction: tx, recommendation } = result;
  const missed = Math.max(0, Math.round((tx.best_reward - tx.reward) * 100) / 100);
  const bestName = recommendation.best?.card.name;
  const cat = getCategory(tx.category || qr.category);
  const card = recommendation.options.find((o) => o.card.id === tx.card_id)?.card;
  const units = card ? formatUnits(tx.reward, card.reward_type, card.point_value) : null;

  return (
    <div className="animate-fade-up flex min-h-[70dvh] flex-col pt-6">
      <div className="flex flex-col items-center text-center" role="status" aria-live="polite">
        <span className="animate-pop flex h-20 w-20 items-center justify-center rounded-full bg-success text-white shadow-card dark:text-[#04140d]">
          <svg
            width={40}
            height={40}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path className="animate-check-draw" d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h1 ref={headingRef} tabIndex={-1} className="mt-5 text-2xl font-bold tracking-tight outline-none">
          Оплачено
        </h1>
        <p className="mt-1 flex items-center gap-1.5 text-muted">
          <span aria-hidden="true">{cat.icon}</span>
          <span className="min-w-0 truncate">{tx.merchant || qr.merchant.name}</span>
          <SbpBadge />
        </p>
        <p className="mt-3 text-[40px] leading-none font-bold tracking-tight">
          <Money value={tx.amount} />
        </p>
        <p className="mt-2 text-sm text-muted">
          Картой {tx.card_name} •• {tx.card_last4}
        </p>
      </div>

      <Surface className="mt-7 p-5">
        <p className="text-sm font-medium text-muted">Вы получите</p>
        <p className="mt-1 text-[32px] leading-none font-bold tracking-tight text-success">
          <Money value={tx.reward} sign="+" forceDecimals />
        </p>
        {units ? <p className="mt-1 text-sm text-muted">≈ {units}</p> : null}

        {!tx.was_optimal && missed > 0 ? (
          <div className="mt-4 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning">
            <p className="font-semibold">
              Упущено <Money value={missed} forceDecimals />
            </p>
            <p className="mt-0.5">
              {bestName ? `Карта «${bestName}»` : "Лучшая карта"} дала бы <Money value={tx.best_reward} forceDecimals />.
              {overridden ? " Вы выбрали другую карту вручную." : ""}
            </p>
          </div>
        ) : (
          <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1.5 text-sm font-semibold text-success">
            <CheckIcon size={16} /> Оптимальный выбор
          </p>
        )}
      </Surface>

      {tx.operation_id ? (
        <p className="mt-4 text-center text-[12px] break-all text-muted">
          Операция СБП <span className="num font-mono">{tx.operation_id}</span>
        </p>
      ) : null}

      <div className="mt-auto grid gap-3 pt-8">
        <Link href="/" className={btn.primary}>
          Готово
        </Link>
        <button type="button" onClick={onNew} className={btn.secondary}>
          <QrIcon size={20} />
          Ещё платёж
        </button>
      </div>
    </div>
  );
}
