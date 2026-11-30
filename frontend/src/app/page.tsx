"use client";

import Link from "next/link";
import { BankCardVisual } from "@/components/BankCard";
import { BluetoothIcon, ChevronRightIcon, KeyboardIcon, PlusIcon, ReceiptIcon } from "@/components/icons";
import { TransactionListSkeleton, TransactionRow } from "@/components/TransactionRow";
import {
  EmptyState,
  ErrorState,
  LoadingBlock,
  Money,
  Section,
  sectionLink,
  Skeleton,
  Surface,
} from "@/components/ui";
import { api } from "@/lib/api";
import { maxRate } from "@/lib/cards";
import { formatRate, formatShare, formatShortDate } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks";

function greetingFor(hour: number | null): string {
  if (hour === null) return "Здравствуйте";
  if (hour < 5) return "Доброй ночи";
  if (hour < 12) return "Доброе утро";
  if (hour < 18) return "Добрый день";
  return "Добрый вечер";
}

const monthFmt = new Intl.DateTimeFormat("ru-RU", { month: "long" });

export default function HomePage() {
  const now = useNow();
  const hour = now === null ? null : new Date(now).getHours();
  const month = now === null ? null : monthFmt.format(now);

  const stats = useApi("stats", (s) => api.stats(s));
  const cards = useApi("cards", (s) => api.cards(s));
  const txs = useApi("tx5", (s) => api.transactions(5, s));

  return (
    <div className="animate-fade-up">
      <header className="flex items-center justify-between gap-3 pt-1 pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4a78ff] to-[#1b3fb8] text-[14px] font-bold tracking-tight text-white shadow-soft"
            aria-hidden="true"
          >
            SP
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-muted">{greetingFor(hour)}</p>
            <h1 className="display truncate text-[22px] leading-tight font-bold">SmartPay</h1>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-surface px-3 py-1.5 text-[12px] font-semibold text-muted shadow-soft ring-1 ring-line">
          Демо-режим
        </span>
      </header>

      {/* Month summary */}
      <section aria-labelledby="summary-title">
        {stats.error && !stats.data ? (
          <ErrorState error={stats.error} onRetry={stats.reload} title="Не удалось загрузить статистику" />
        ) : !stats.data ? (
          <LoadingBlock>
            <Skeleton className="h-[214px] rounded-surface" />
          </LoadingBlock>
        ) : (
          <div
            className="relative overflow-hidden rounded-surface p-5 text-white shadow-card ring-1 ring-white/5"
            style={{ background: "linear-gradient(150deg, var(--hero-from), var(--hero-to))" }}
          >
            <div
              className="pointer-events-none absolute -top-28 -right-24 h-72 w-72 rounded-full bg-[#3d6dff]/35 blur-3xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-32 -left-16 h-56 w-56 rounded-full bg-[#2fd1a0]/10 blur-3xl"
              aria-hidden="true"
            />
            <p id="summary-title" className="relative text-[14px] font-medium text-white/70">
              Кэшбэк за {month ?? "месяц"}
            </p>
            <p className="display relative mt-1.5 text-[44px] leading-none font-bold">
              <Money value={stats.data.month_reward} forceDecimals />
            </p>
            <dl className="relative mt-6 grid grid-cols-3 gap-2 rounded-2xl bg-white/[0.06] p-3 text-sm ring-1 ring-white/10">
              <div className="min-w-0">
                <dt className="text-[12px] text-white/60">Траты</dt>
                <dd className="mt-0.5 truncate font-semibold">
                  <Money value={stats.data.month_spent} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[12px] text-white/60">Упущено</dt>
                <dd className={`mt-0.5 truncate font-semibold ${stats.data.month_missed > 0 ? "text-[#ffc56b]" : ""}`}>
                  <Money value={stats.data.month_missed} forceDecimals />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[12px] text-white/60">Оптимально</dt>
                <dd className="num mt-0.5 font-semibold">{formatShare(stats.data.optimal_share)}</dd>
              </div>
            </dl>
            <div
              className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-white/12"
              role="meter"
              aria-label="Доля оптимальных платежей"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(stats.data.optimal_share * 100)}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#5fe3b0] to-[#3ccb80]"
                style={{ width: formatShare(stats.data.optimal_share) }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Pay CTA: Bluetooth payment at a terminal nearby, manual entry as a secondary option */}
      <div className="mt-3 grid grid-cols-[1fr_auto] gap-2.5">
        <Link
          href="/pay"
          className="flex min-h-[76px] items-center gap-3 rounded-surface bg-primary px-4 py-3 text-primary-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_12px_24px_-12px_var(--primary)] transition-[background-color,transform] hover:bg-primary-hover active:scale-[0.98]"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-white/15">
            <BluetoothIcon size={22} strokeWidth={2.2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] leading-tight font-semibold">Оплатить</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-white/80">
              Поднесите телефон к терминалу — подберём лучшую карту
            </span>
          </span>
        </Link>
        <Link
          href="/pay/manual"
          className="flex min-h-[76px] w-[88px] flex-col items-center justify-center gap-1.5 rounded-surface bg-surface px-2 text-center text-[12px] leading-tight font-semibold text-fg shadow-soft ring-1 ring-line transition-[background-color,transform] hover:bg-surface-2 active:scale-[0.98]"
        >
          <KeyboardIcon size={22} className="text-accent" />
          Ввести вручную
        </Link>
      </div>

      {/* Cards */}
      <Section
        title="Мои карты"
        action={
          <Link href="/cards" className={sectionLink}>
            Все
            <ChevronRightIcon size={18} />
          </Link>
        }
      >
        {cards.error && !cards.data ? (
          <ErrorState error={cards.error} onRetry={cards.reload} title="Не удалось загрузить карты" compact />
        ) : !cards.data ? (
          <LoadingBlock>
            <div className="flex gap-3 overflow-hidden pt-1">
              <Skeleton className="aspect-[1.586] w-[74%] shrink-0 rounded-card" />
              <Skeleton className="aspect-[1.586] w-[74%] shrink-0 rounded-card" />
            </div>
          </LoadingBlock>
        ) : (
          <div
            className="no-scrollbar -mx-4 -mb-6 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pt-1 pb-10"
            role="list"
            aria-label="Карты"
          >
            {cards.data.map((c) => (
              <Link
                key={c.id}
                href={`/cards/${c.id}`}
                role="listitem"
                draggable={false}
                className="w-[74%] shrink-0 snap-start snap-always rounded-card transition-transform pointer-fine:active:scale-[0.98]"
                aria-label={`${c.bank} ${c.name}, карта •••• ${c.last4}, до ${formatRate(maxRate(c))}${c.is_active ? "" : ", неактивна"}`}
              >
                <BankCardVisual {...c} size="md" badge={`до ${formatRate(maxRate(c))}`} />
              </Link>
            ))}
            <Link
              href="/cards/new"
              role="listitem"
              draggable={false}
              className="flex w-[34%] shrink-0 snap-end snap-always flex-col items-center justify-center gap-2.5 rounded-card border-[1.5px] border-dashed border-line-strong px-2 text-center text-[13px] leading-tight font-semibold text-muted transition-colors hover:bg-surface hover:text-fg"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-soft text-accent">
                <PlusIcon size={20} />
              </span>
              Добавить карту
            </Link>
          </div>
        )}
      </Section>

      {/* Transactions */}
      <Section
        title="Последние платежи"
        className="mt-4"
        action={
          <Link href="/history" className={sectionLink}>
            История
            <ChevronRightIcon size={18} />
          </Link>
        }
      >
        {txs.error && !txs.data ? (
          <ErrorState error={txs.error} onRetry={txs.reload} title="Не удалось загрузить платежи" compact />
        ) : !txs.data ? (
          <LoadingBlock>
            <Surface>
              <TransactionListSkeleton rows={3} />
            </Surface>
          </LoadingBlock>
        ) : txs.data.length === 0 ? (
          <EmptyState
            icon={<ReceiptIcon size={26} />}
            title="Платежей пока нет"
            text="Совершите первую оплату — мы подскажем лучшую карту."
          />
        ) : (
          <Surface className="overflow-hidden">
            <ul className="divide-y divide-line">
              {txs.data.slice(0, 5).map((tx) => (
                <TransactionRow
                  key={tx.id}
                  tx={tx}
                  showDate={now === null ? undefined : formatShortDate(tx.created_at, new Date(now))}
                />
              ))}
            </ul>
          </Surface>
        )}
      </Section>
    </div>
  );
}
