"use client";

import Link from "next/link";
import { BankCardVisual, CardThumb } from "@/components/BankCard";
import { CategoryGlyph } from "@/components/CategoryIcon";
import { CardsIcon, ChevronRightIcon, PlusIcon } from "@/components/icons";
import {
  btn,
  EmptyState,
  ErrorState,
  LoadingBlock,
  Money,
  PageHeader,
  Section,
  Skeleton,
  Surface,
} from "@/components/ui";
import { api } from "@/lib/api";
import { maxRate, sortedCategoryRates } from "@/lib/cards";
import { formatMoney, formatRate, REWARD_TYPE_LABEL } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Card } from "@/lib/types";
import { withPageTransition } from "@/components/PageTransition";

function CardsPage() {
  const cards = useApi("cards", (s) => api.cards(s));

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Мои карты"
        subtitle={cards.data ? `${cards.data.length} шт. · активных ${cards.data.filter((c) => c.is_active).length}` : undefined}
        action={
          <Link href="/cards/new" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_14px_-6px_var(--primary)] transition-[background-color,transform] hover:bg-primary-hover active:scale-95" aria-label="Добавить карту">
            <PlusIcon size={22} />
          </Link>
        }
      />

      {cards.error && !cards.data ? (
        <ErrorState error={cards.error} onRetry={cards.reload} title="Не удалось загрузить карты" />
      ) : !cards.data ? (
        <LoadingBlock>
          <div aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className={i > 0 ? "-mt-[47%]" : ""}>
                <Skeleton className="aspect-[1.586] w-full rounded-card ring-4 ring-bg" />
              </div>
            ))}
          </div>
          <Skeleton className="mt-8 h-56 rounded-surface" />
        </LoadingBlock>
      ) : cards.data.length === 0 ? (
        <EmptyState
          icon={<CardsIcon size={26} />}
          title="Карт пока нет"
          text="Добавьте карты с их условиями кэшбэка — и мы будем подсказывать, какой платить."
          action={
            <Link href="/cards/new" className={btn.primary}>
              <PlusIcon size={20} />
              Добавить карту
            </Link>
          }
        />
      ) : (
        <>
          {/* Wallet: cards overlap like in a wallet app; the focused / hovered card lifts above the stack. */}
          <ul className="wallet-stack pb-1" aria-label="Карты">
            {cards.data.map((card) => (
              <li key={card.id} className="relative">
                <Link
                  href={`/cards/${card.id}`}
                  className="group relative block rounded-card transition-transform duration-200 ease-out hover:z-10 hover:-translate-y-2 focus-visible:z-10 focus-visible:-translate-y-2 active:scale-[0.99]"
                  aria-label={`Изменить карту ${card.bank} ${card.name} •••• ${card.last4}${card.is_active ? "" : ", неактивна"}`}
                >
                  <BankCardVisual
                    {...card}
                    badge={`${REWARD_TYPE_LABEL[card.reward_type]} до ${formatRate(maxRate(card))}`}
                  />
                </Link>
              </li>
            ))}
          </ul>

          <Section title="Условия вознаграждения">
            <Surface className="overflow-hidden">
              <ul className="divide-y divide-line">
                {cards.data.map((card) => (
                  <li key={card.id}>
                    <CardTerms card={card} />
                  </li>
                ))}
              </ul>
            </Surface>
          </Section>
        </>
      )}
    </div>
  );
}

function CardTerms({ card }: { card: Card }) {
  const rates = sortedCategoryRates(card);
  return (
    <Link
      href={`/cards/${card.id}`}
      className="flex gap-3.5 px-4 py-3.5 transition-colors hover:bg-surface-2"
      aria-label={`Условия карты ${card.bank} ${card.name} •••• ${card.last4}`}
    >
      <CardThumb color={card.color} payment_system={card.payment_system} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 truncate text-[16px] font-semibold tracking-[-0.01em]">
            {card.name} <span className="font-medium text-muted">•• {card.last4}</span>
          </p>
          <p className="num shrink-0 text-[15px] font-semibold text-success">до {formatRate(maxRate(card))}</p>
        </div>
        <p className="mt-0.5 truncate text-[13px] text-muted">
          {card.bank}
          {" · "}
          {card.monthly_cap !== null ? (
            <>
              лимит <Money value={card.monthly_cap} /> в месяц
            </>
          ) : (
            "без лимита"
          )}
          {card.reward_type !== "cashback"
            ? ` · 1 ${card.reward_type === "points" ? "балл" : "миля"} = ${formatMoney(card.point_value, { forceDecimals: !Number.isInteger(card.point_value) })}`
            : ""}
          {card.is_active ? "" : " · неактивна"}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[12px]">
          <span className="num inline-flex items-center rounded-lg bg-surface-2 px-2 py-1 font-semibold text-fg/80">
            На всё {formatRate(card.base_rate)}
          </span>
          {rates.slice(0, 4).map((r) => (
            <span
              key={r.category}
              className="num inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2 py-1 font-semibold text-accent"
            >
              <CategoryGlyph id={r.category} size={13} />
              {r.meta.name} {formatRate(r.rate)}
            </span>
          ))}
          {rates.length > 4 ? (
            <span className="inline-flex items-center rounded-lg bg-surface-2 px-2 py-1 font-semibold text-muted">
              +{rates.length - 4}
            </span>
          ) : null}
        </div>
      </div>
      <ChevronRightIcon size={18} className="mt-1 shrink-0 self-center text-muted" />
    </Link>
  );
}

export default withPageTransition(CardsPage);
