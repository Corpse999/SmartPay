"use client";

import { getCategory } from "@/lib/categories";
import { formatTime } from "@/lib/format";
import type { Transaction } from "@/lib/types";
import { BleBadge, Money, SbpBadge } from "./ui";

export function TransactionRow({ tx, showDate }: { tx: Transaction; showDate?: string }) {
  const cat = getCategory(tx.category);
  const missed = Math.max(0, tx.best_reward - tx.reward);
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-xl"
        aria-hidden="true"
      >
        {cat.icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium">{tx.merchant}</span>
          {tx.channel === "ble" ? <BleBadge /> : tx.channel === "sbp_qr" ? <SbpBadge /> : null}
        </p>
        <p className="truncate text-[13px] text-muted">
          {showDate ?? formatTime(tx.created_at)}
          {" · "}
          {tx.card_name} ••{tx.card_last4}
        </p>
        {!tx.was_optimal ? (
          <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[12px] font-semibold text-warning">
            Не оптимально: упущено <Money value={missed} forceDecimals />
          </p>
        ) : null}
      </div>
      <div className="shrink-0 text-right">
        <p className="font-semibold">
          <Money value={tx.amount} sign="-" />
        </p>
        <p className="text-[13px] font-semibold text-success">
          <Money value={tx.reward} sign="+" forceDecimals />
        </p>
      </div>
    </li>
  );
}

export function TransactionListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-line">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <div className="skeleton h-11 w-11 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-4 w-2/5 rounded-lg" />
            <div className="skeleton h-3 w-3/5 rounded-lg" />
          </div>
          <div className="space-y-2">
            <div className="skeleton ml-auto h-4 w-16 rounded-lg" />
            <div className="skeleton ml-auto h-3 w-12 rounded-lg" />
          </div>
        </li>
      ))}
    </ul>
  );
}
