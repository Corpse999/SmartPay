"use client";

import Link from "next/link";
import { BankCardVisual } from "@/components/BankCard";
import { PlusIcon } from "@/components/icons";
import { btn, EmptyState, ErrorState, LoadingBlock, Money, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { maxRate, sortedCategoryRates } from "@/lib/cards";
import { formatMoney, formatRate, REWARD_TYPE_LABEL } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Card } from "@/lib/types";

export default function CardsPage() {
  const cards = useApi("cards", (s) => api.cards(s));

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Мои карты"
        subtitle={cards.data ? `${cards.data.length} шт. · активных ${cards.data.filter((c) => c.is_active).length}` : undefined}
        action={
          <Link
            href="/cards/new"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-fg shadow-soft"
            aria-label="Добавить карту"
          >
            <PlusIcon />
          </Link>
        }
      />

      {cards.error && !cards.data ? (
        <ErrorState error={cards.error} onRetry={cards.reload} title="Не удалось загрузить карты" />
      ) : !cards.data ? (
        <LoadingBlock>
          <div className="space-y-6">
            {[0, 1].map((i) => (
              <div key={i}>
                <Skeleton className="aspect-[1.586] w-full rounded-card" />
                <Skeleton className="mt-3 h-5 w-2/3" />
              </div>
            ))}
          </div>
        </LoadingBlock>
      ) : cards.data.length === 0 ? (
        <EmptyState
          icon="💳"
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
        <ul className="space-y-7">
          {cards.data.map((card) => (
            <li key={card.id}>
              <CardItem card={card} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CardItem({ card }: { card: Card }) {
  const rates = sortedCategoryRates(card);
  return (
    <Link
      href={`/cards/${card.id}`}
      className="group block rounded-card"
      aria-label={`Изменить карту ${card.bank} ${card.name} •••• ${card.last4}`}
    >
      <BankCardVisual
        {...card}
        badge={`${REWARD_TYPE_LABEL[card.reward_type]} до ${formatRate(maxRate(card))}`}
        className="transition-transform group-active:scale-[0.99]"
      />
      <div className="mt-3 flex flex-wrap gap-1.5 text-[13px]">
        <span className="num rounded-full bg-surface px-2.5 py-1 font-medium ring-1 ring-line">
          На всё {formatRate(card.base_rate)}
        </span>
        {rates.slice(0, 4).map((r) => (
          <span key={r.category} className="num rounded-full bg-accent-soft px-2.5 py-1 font-medium text-accent">
            <span aria-hidden="true">{r.meta.icon}</span> {r.meta.name} {formatRate(r.rate)}
          </span>
        ))}
        {rates.length > 4 ? (
          <span className="rounded-full bg-surface-2 px-2.5 py-1 font-medium text-muted">+{rates.length - 4}</span>
        ) : null}
      </div>
      <p className="mt-2 text-[13px] text-muted">
        {card.monthly_cap !== null ? (
          <>
            Лимит <Money value={card.monthly_cap} /> в месяц
          </>
        ) : (
          "Без лимита"
        )}
        {card.reward_type !== "cashback" ? ` · 1 ${card.reward_type === "points" ? "балл" : "миля"} = ${formatMoney(card.point_value, { forceDecimals: !Number.isInteger(card.point_value) })}` : ""}
      </p>
    </Link>
  );
}
