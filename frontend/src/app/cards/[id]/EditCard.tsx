"use client";

import Link from "next/link";
import { CardForm } from "@/components/CardForm";
import { SearchOffIcon } from "@/components/icons";
import { btn, EmptyState, ErrorState, LoadingBlock, Skeleton } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useApi } from "@/lib/hooks";

export function EditCard({ id }: { id: string }) {
  const numericId = /^\d+$/.test(id) ? Number(id) : null;
  const card = useApi(numericId === null ? null : `card:${numericId}`, (s) => api.card(numericId ?? 0, s));

  const notFound = numericId === null || (card.error instanceof ApiError && card.error.status === 404);

  if (notFound) {
    return (
      <EmptyState
        icon={<SearchOffIcon size={26} />}
        title="Карта не найдена"
        text="Возможно, она была удалена."
        action={
          <Link href="/cards" className={btn.secondary}>
            К списку карт
          </Link>
        }
      />
    );
  }
  if (card.error && !card.data) {
    return <ErrorState error={card.error} onRetry={card.reload} title="Не удалось загрузить карту" />;
  }
  if (!card.data) {
    return (
      <LoadingBlock>
        <Skeleton className="mx-auto aspect-[1.586] w-full max-w-[340px] rounded-card" />
        <Skeleton className="mt-6 h-72 rounded-surface" />
      </LoadingBlock>
    );
  }
  return <CardForm key={card.data.id} card={card.data} />;
}
