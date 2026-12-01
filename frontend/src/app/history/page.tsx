"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { CardsIcon, ReceiptIcon, TargetIcon } from "@/components/icons";
import { TransactionListSkeleton, TransactionRow } from "@/components/TransactionRow";
import {
  btn,
  EmptyState,
  ErrorState,
  IconTile,
  LoadingBlock,
  Money,
  PageHeader,
  Section,
  SegmentedControl,
  Skeleton,
  Surface,
} from "@/components/ui";
import { api } from "@/lib/api";
import { getCategory } from "@/lib/categories";
import { dayKey, formatDayLabel, formatShare } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks";
import type { Stats, Transaction } from "@/lib/types";
import { withPageTransition } from "@/components/PageTransition";

type Breakdown = "category" | "card";
type TxFilter = "all" | "missed";

function HistoryPage() {
  const stats = useApi("stats", (s) => api.stats(s));
  const txs = useApi("tx200", (s) => api.transactions(200, s));
  const now = useNow();
  const [breakdown, setBreakdown] = useState<Breakdown>("category");
  const [filter, setFilter] = useState<TxFilter>("all");

  const groups = useMemo(() => {
    const list = (txs.data ?? []).filter((t) => filter === "all" || !t.was_optimal);
    const out: { key: string; first: string; items: Transaction[] }[] = [];
    for (const tx of list) {
      const k = dayKey(tx.created_at);
      const last = out[out.length - 1];
      if (last && last.key === k) last.items.push(tx);
      else out.push({ key: k, first: tx.created_at, items: [tx] });
    }
    return out;
  }, [txs.data, filter]);

  return (
    <div className="animate-fade-up">
      <PageHeader title="История" subtitle="Статистика за текущий месяц" />

      {stats.error && !stats.data ? (
        <ErrorState error={stats.error} onRetry={stats.reload} title="Не удалось загрузить статистику" />
      ) : !stats.data ? (
        <LoadingBlock>
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[84px] rounded-surface" />
            ))}
          </div>
          <Skeleton className="mt-6 h-64 rounded-surface" />
        </LoadingBlock>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3">
            <Kpi label="Получено" value={<Money value={stats.data.month_reward} forceDecimals />} tone="success" />
            <Kpi label="Потрачено" value={<Money value={stats.data.month_spent} />} />
            <Kpi
              label="Упущено"
              value={<Money value={stats.data.month_missed} forceDecimals />}
              tone={stats.data.month_missed > 0 ? "warning" : undefined}
            />
            <Kpi label="Оптимальных платежей" value={<span className="num">{formatShare(stats.data.optimal_share)}</span>} />
          </dl>

          <Section title="Структура трат">
            <SegmentedControl<Breakdown>
              label="Разбивка статистики"
              value={breakdown}
              onChange={setBreakdown}
              options={[
                { value: "category", label: "По категориям" },
                { value: "card", label: "По картам" },
              ]}
              className="mb-3"
            />
            <Breakdowns stats={stats.data} mode={breakdown} />
          </Section>
        </>
      )}

      <Section
        title="Платежи"
        action={
          <SegmentedControl<TxFilter>
            label="Фильтр платежей"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Все" },
              { value: "missed", label: "С потерями" },
            ]}
            className="w-[228px]"
          />
        }
      >
        {txs.error && !txs.data ? (
          <ErrorState error={txs.error} onRetry={txs.reload} title="Не удалось загрузить платежи" />
        ) : !txs.data ? (
          <LoadingBlock>
            <Surface>
              <TransactionListSkeleton rows={5} />
            </Surface>
          </LoadingBlock>
        ) : txs.data.length === 0 ? (
          <EmptyState
            icon={<ReceiptIcon size={26} />}
            title="Платежей пока нет"
            text="Здесь появится история оплат."
            action={
              <Link href="/pay" className={btn.primary}>
                Оплатить
              </Link>
            }
          />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<TargetIcon size={26} />}
            title="Все платежи оптимальны"
            text="Вы ни разу не упустили кэшбэк. Так держать!"
          />
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <section key={g.key} aria-label={now === null ? undefined : formatDayLabel(g.first, new Date(now))}>
                <h3 className="mb-2 px-1 text-[13px] font-semibold tracking-[0.02em] text-muted first-letter:uppercase">
                  {now === null ? " " : formatDayLabel(g.first, new Date(now))}
                </h3>
                <Surface className="overflow-hidden">
                  <ul className="divide-y divide-line">
                    {g.items.map((tx) => (
                      <TransactionRow key={tx.id} tx={tx} />
                    ))}
                  </ul>
                </Surface>
              </section>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "success" | "warning" }) {
  return (
    <div className="rounded-surface bg-surface p-4 shadow-soft ring-1 ring-line">
      <dt className="text-[13px] font-medium text-muted">{label}</dt>
      <dd
        className={`display mt-1 truncate text-[22px] leading-tight font-bold ${
          tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function Breakdowns({ stats, mode }: { stats: Stats; mode: Breakdown }) {
  const rows =
    mode === "category"
      ? stats.by_category.map((r) => {
          const c = getCategory(r.category);
          return {
            key: r.category,
            label: c.name,
            icon: <CategoryIcon id={c.id} size="md" />,
            spent: r.spent,
            reward: r.reward,
          };
        })
      : stats.by_card.map((r, i) => ({
          key: `${r.card_id ?? "deleted"}-${i}`,
          label: r.card_name,
          icon: (
            <IconTile tone="neutral">
              <CardsIcon size={21} />
            </IconTile>
          ),
          spent: r.spent,
          reward: r.reward,
        }));
  const sorted = [...rows].sort((a, b) => b.spent - a.spent);
  const max = sorted.reduce((m, r) => Math.max(m, r.spent), 0);

  if (sorted.length === 0) {
    return (
      <p className="rounded-surface bg-surface-2 px-4 py-6 text-center text-sm text-muted">
        В этом месяце трат ещё не было.
      </p>
    );
  }

  return (
    <Surface className="p-4">
      <ul className="space-y-4">
        {sorted.map((r) => {
          const pct = max > 0 ? Math.max(2, (r.spent / max) * 100) : 0;
          const rate = r.spent > 0 ? (r.reward / r.spent) * 100 : 0;
          return (
            <li key={r.key} className="flex items-center gap-3.5">
              {r.icon}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3 text-[15px]">
                  <span className="min-w-0 truncate font-semibold">{r.label}</span>
                  <span className="shrink-0 font-semibold">
                    <Money value={r.spent} />
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 text-[12px] text-muted">
                  Вознаграждение <Money value={r.reward} forceDecimals className="font-semibold text-success" />
                  {r.spent > 0 ? <span className="num"> · {rate.toFixed(1).replace(".", ",")}% эффективно</span> : null}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </Surface>
  );
}

export default withPageTransition(HistoryPage);
