"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { DetailRow, merchantAddress } from "@/components/ble/common";
import { CategoryIcon } from "@/components/CategoryIcon";
import { BluetoothIcon, CheckIcon } from "@/components/icons";
import { BleBadge, btn, Money, Surface } from "@/components/ui";
import { getCategory } from "@/lib/categories";
import { formatDateTime, formatUnits } from "@/lib/format";
import type { NearbyInvoice, PaymentResult } from "@/lib/types";

export function BleSuccess({
  invoice,
  result,
  overridden,
  onNew,
}: {
  invoice: NearbyInvoice;
  result: PaymentResult;
  overridden: boolean;
  onNew: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), []);

  const { transaction: tx, recommendation } = result;
  const { merchant } = invoice;
  const missed = Math.max(0, Math.round((tx.best_reward - tx.reward) * 100) / 100);
  const bestName = recommendation.best?.card.name;
  const cat = getCategory(tx.category || invoice.category);
  const card = recommendation.options.find((o) => o.card.id === tx.card_id)?.card;
  const units = card ? formatUnits(tx.reward, card.reward_type, card.point_value) : null;
  const paidAt = formatDateTime(tx.created_at);
  const address = merchantAddress(merchant);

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
        <h1 ref={headingRef} tabIndex={-1} className="display mt-5 text-[26px] font-bold outline-none">
          Оплачено
        </h1>
        <p className="mt-1.5 flex max-w-full items-center gap-2 text-muted">
          <CategoryIcon id={cat.id} size="xs" />
          <span className="min-w-0 truncate">{tx.merchant || merchant.name}</span>
          <BleBadge />
        </p>
        <p className="display mt-3 text-[44px] leading-none font-bold">
          <Money value={tx.amount} />
        </p>
        <p className="mt-2.5 text-sm text-muted">
          Картой {tx.card_name} •• {tx.card_last4}
        </p>
      </div>

      <Surface className="mt-7 p-5">
        <p className="text-sm font-medium text-muted">Вы получите</p>
        <p className="display mt-1.5 text-[32px] leading-none font-bold text-success">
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

      <section aria-labelledby="ble-receipt-title" className="mt-3">
        <Surface className="px-5 pt-4 pb-1">
          <h2 id="ble-receipt-title" className="text-[13px] font-semibold tracking-[0.04em] text-muted uppercase">
            Чек
          </h2>
          <dl className="mt-1 divide-y divide-line text-sm">
            <DetailRow label="Получатель" value={merchant.legal_name || merchant.name} />
            <DetailRow label="ИНН" value={merchant.inn} mono />
            {address ? <DetailRow label="Адрес" value={address} /> : null}
            <DetailRow label="Заказ" value={`№ ${invoice.order_number}`} mono />
            <DetailRow label="Терминал" value={`№ ${merchant.terminal_id}`} mono />
            {invoice.purpose ? <DetailRow label="Назначение" value={invoice.purpose} /> : null}
            {paidAt ? <DetailRow label="Дата и время" value={paidAt} /> : null}
            {tx.operation_id ? (
              <div className="py-2.5">
                <dt className="text-muted">Номер операции</dt>
                <dd className="num mt-0.5 font-mono text-[13px] font-medium break-all">{tx.operation_id}</dd>
              </div>
            ) : null}
          </dl>
        </Surface>
      </section>

      <div className="mt-auto grid gap-3 pt-8">
        <Link href="/" className={btn.primary}>
          Готово
        </Link>
        <button type="button" onClick={onNew} className={btn.secondary}>
          <BluetoothIcon size={20} />
          Новый платёж
        </button>
      </div>
    </div>
  );
}
