"use client";

import Link from "next/link";
import { BankCardVisual } from "@/components/BankCard";
import { BluetoothIcon, ChevronRightIcon, PayIcon, PlusIcon } from "@/components/icons";
import { TransactionListSkeleton, TransactionRow } from "@/components/TransactionRow";
import { EmptyState, ErrorState, LoadingBlock, Money, Section, Skeleton, Surface } from "@/components/ui";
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
      <header className="flex items-center justify-between pt-2 pb-5">
        <div>
          <p className="text-sm font-medium text-muted">{greetingFor(hour)} 👋</p>
          <h1 className="text-[28px] leading-tight font-bold tracking-tight">SmartPay</h1>
        </div>
        <span className="rounded-full bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent">Демо</span>
      </header>

      {/* Month summary */}
      <section aria-labelledby="summary-title">
        {stats.error && !stats.data ? (
          <ErrorState error={stats.error} onRetry={stats.reload} title="Не удалось загрузить статистику" />
        ) : !stats.data ? (
          <LoadingBlock>
            <Skeleton className="h-[188px] rounded-surface" />
          </LoadingBlock>
        ) : (
          <div
            className="relative overflow-hidden rounded-surface p-5 text-white shadow-card"
            style={{ background: "linear-gradient(140deg, var(--hero-from), var(--hero-to))" }}
          >
            <div
              className="pointer-events-none absolute -top-24 -right-20 h-64 w-64 rounded-full bg-[#7c74ff]/30 blur-3xl"
              aria-hidden="true"
            />
            <p id="summary-title" className="relative text-sm font-medium text-white/75">
              Кэшбэк за {month ?? "месяц"}
            </p>
            <p className="relative mt-1 text-[40px] leading-none font-bold tracking-tight">
              <Money value={stats.data.month_reward} forceDecimals />
            </p>
            <dl className="relative mt-5 grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-white/65">Траты</dt>
                <dd className="mt-0.5 font-semibold">
                  <Money value={stats.data.month_spent} />
                </dd>
              </div>
              <div>
                <dt className="text-white/65">Упущено</dt>
                <dd className={`mt-0.5 font-semibold ${stats.data.month_missed > 0 ? "text-[#ffc56b]" : ""}`}>
                  <Money value={stats.data.month_missed} forceDecimals />
                </dd>
              </div>
              <div>
                <dt className="text-white/65">Оптимально</dt>
                <dd className="num mt-0.5 font-semibold">{formatShare(stats.data.optimal_share)}</dd>
              </div>
            </dl>
            <div
              className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-white/15"
              role="meter"
              aria-label="Доля оптимальных платежей"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(stats.data.optimal_share * 100)}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#7ef0c0] to-[#4ade9b]"
                style={{ width: formatShare(stats.data.optimal_share) }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Pay CTA: Bluetooth payment at a terminal nearby, manual entry as a secondary option */}
      <Link
        href="/pay"
        className="mt-5 flex min-h-16 items-center justify-between gap-3 rounded-surface bg-primary px-5 py-4 text-primary-fg shadow-card transition-transform active:scale-[0.98]"
      >
        <span className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15">
            <BluetoothIcon size={22} />
          </span>
          <span>
            <span className="block text-lg font-semibold">Оплатить</span>
            <span className="block text-sm text-white/80">Поднесите телефон к терминалу — подберём лучшую карту</span>
          </span>
        </span>
        <ChevronRightIcon />
      </Link>
      <Link
        href="/pay/manual"
        className="mt-2 flex min-h-11 items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold text-accent transition-colors hover:bg-accent-soft"
      >
        <PayIcon size={18} />
        Ввести вручную
      </Link>

      {/* Cards */}
      <Section
        title="Мои карты"
        action={
          <Link href="/cards" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-accent">
            Все
          </Link>
        }
      >
        {cards.error && !cards.data ? (
          <ErrorState error={cards.error} onRetry={cards.reload} title="Не удалось загрузить карты" compact />
        ) : !cards.data ? (
          <LoadingBlock>
            <div className="flex gap-3 overflow-hidden">
              <Skeleton className="aspect-[1.586] w-[72%] shrink-0 rounded-card" />
              <Skeleton className="aspect-[1.586] w-[72%] shrink-0 rounded-card" />
            </div>
          </LoadingBlock>
        ) : (
          <div
            className="no-scrollbar -mx-4 -mb-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pt-1 pb-10"
            role="list"
            aria-label="Карты"
          >
            {cards.data.map((c) => (
              <Link
                key={c.id}
                href={`/cards/${c.id}`}
                role="listitem"
                className="w-[72%] shrink-0 snap-start rounded-card"
                aria-label={`${c.bank} ${c.name}, карта •••• ${c.last4}, до ${formatRate(maxRate(c))}${c.is_active ? "" : ", неактивна"}`}
              >
                <BankCardVisual {...c} size="md" badge={`до ${formatRate(maxRate(c))}`} />
              </Link>
            ))}
            <Link
              href="/cards/new"
              role="listitem"
              className="flex aspect-[1.586] w-[44%] shrink-0 snap-start flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong text-sm font-semibold text-muted transition-colors hover:text-fg"
            >
              <PlusIcon />
              Добавить карту
            </Link>
          </div>
        )}
      </Section>

      {/* Transactions */}
      <Section
        title="Последние платежи"
        className="mt-3"
        action={
          <Link href="/history" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-accent">
            История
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
            icon="🧾"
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
