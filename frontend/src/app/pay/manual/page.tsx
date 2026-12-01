"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { BestCard, NoCards, OptionRow } from "@/components/CardOptions";
import { CategoryGlyph, CategoryIcon } from "@/components/CategoryIcon";
import { CardsIcon, CheckIcon, PlusIcon, SearchIcon, SparkleIcon } from "@/components/icons";
import {
  btn,
  EmptyState,
  ErrorState,
  FormError,
  LoadingBlock,
  Money,
  PageHeader,
  Section,
  Skeleton,
  Surface,
} from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { CATEGORIES, getCategory } from "@/lib/categories";
import { formatMoney, formatUnits, parseDecimal, sanitizeAmountInput } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { CardOption, Merchant, PaymentResult, Recommendation } from "@/lib/types";
import { withPageTransition } from "@/components/PageTransition";

const MAX_AMOUNT = 10_000_000;
const QUICK_AMOUNTS = [300, 1000, 2500, 5000];
const MERCHANTS_COLLAPSED = 10;

type Target = { kind: "merchant"; merchant: Merchant } | { kind: "category"; category: string } | null;

interface Done {
  result: PaymentResult;
  overridden: boolean;
}

function ManualPayPage() {
  const merchants = useApi("merchants", (s) => api.merchants(s));
  const cards = useApi("cards", (s) => api.cards(s));

  const [query, setQuery] = useState("");
  const [showAllMerchants, setShowAllMerchants] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [target, setTarget] = useState<Target>(null);
  const [customMerchant, setCustomMerchant] = useState("");
  const [amountText, setAmountText] = useState("");
  const [overrideId, setOverrideId] = useState<number | null>(null);
  const [paying, setPaying] = useState(false);
  // Synchronous guard against double taps (state updates only apply after re-render).
  const payingRef = useRef(false);
  const [payError, setPayError] = useState<unknown>(null);
  const [done, setDone] = useState<Done | null>(null);

  // With Cache Components, hidden routes keep state: clear the success screen when leaving.
  useEffect(() => () => setDone(null), []);

  const category = target ? (target.kind === "merchant" ? target.merchant.category : target.category) : null;
  const amount = parseDecimal(amountText);
  const amountValid = Number.isFinite(amount) && amount > 0 && amount <= MAX_AMOUNT;
  const amountTooBig = Number.isFinite(amount) && amount > MAX_AMOUNT;

  // Debounced recommendation request; stale requests are aborted by useApi.
  const currentKey = amountValid && category ? `${amount}|${category}` : null;
  const debouncedKey = useDebounced(currentKey, 300);
  const effectiveKey = currentKey !== null && debouncedKey === currentKey ? currentKey : null;
  const rec = useApi<Recommendation>(
    effectiveKey ? `rec:${effectiveKey}` : null,
    (signal) => {
      const [a, c] = (effectiveKey ?? "").split("|");
      return api.recommend({ amount: Number(a), category: c }, signal);
    },
    { keepPrevious: true },
  );
  const recPending = currentKey !== null && (effectiveKey === null || rec.loading);
  const recData = currentKey !== null ? rec.data : undefined;
  const recStale = !!recData && (recData.category !== category || Math.abs(recData.amount - amount) > 0.001);

  const options = recData?.options ?? [];
  const best = recData?.best ?? null;
  const selected: CardOption | null = options.find((o) => o.card.id === overrideId) ?? best;
  const isOverride = !!selected && !!best && selected.card.id !== best.card.id;

  const activeCards = cards.data?.filter((c) => c.is_active) ?? null;
  const noActiveCards = activeCards !== null && activeCards.length === 0;

  const filteredMerchants = useMemo(() => {
    const list = merchants.data ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) => m.name.toLowerCase().includes(q) || getCategory(m.category).name.toLowerCase().includes(q),
    );
  }, [merchants.data, query]);
  const visibleMerchants =
    showAllMerchants || query.trim() ? filteredMerchants : filteredMerchants.slice(0, MERCHANTS_COLLAPSED);

  function pickMerchant(m: Merchant) {
    setTarget((t) => (t?.kind === "merchant" && t.merchant.name === m.name ? null : { kind: "merchant", merchant: m }));
    setManualOpen(false);
    setOverrideId(null);
    setPayError(null);
  }

  function pickCategory(id: string) {
    setTarget({ kind: "category", category: id });
    setOverrideId(null);
    setPayError(null);
  }

  function merchantName(): string {
    if (target?.kind === "merchant") return target.merchant.name;
    const custom = customMerchant.trim().slice(0, 60);
    return custom || (category ? getCategory(category).name : "Покупка");
  }

  async function onPay() {
    if (!selected || !category || !amountValid || recStale || payingRef.current) return;
    payingRef.current = true;
    setPaying(true);
    setPayError(null);
    try {
      const result = await api.pay({
        amount: Math.round(amount * 100) / 100,
        category,
        merchant: merchantName(),
        ...(isOverride ? { card_id: selected.card.id } : {}),
      });
      setDone({ result, overridden: isOverride });
      setAmountText("");
      setTarget(null);
      setCustomMerchant("");
      setOverrideId(null);
      setQuery("");
      cards.reload();
      // Caps changed: invalidate the cached recommendation so the same key refetches.
      rec.reload();
    } catch (err) {
      setPayError(err);
    } finally {
      payingRef.current = false;
      setPaying(false);
    }
  }

  function newPayment() {
    setDone(null);
    window.scrollTo({ top: 0 });
  }

  if (done) return <PaySuccess done={done} onNew={newPayment} />;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Ручной ввод" subtitle="Выберите магазин и сумму — подберём лучшую карту" backHref="/pay" />

      {cards.data && noActiveCards ? (
        <EmptyState
          icon={<CardsIcon size={26} />}
          title="Нет активных карт"
          text="Добавьте карту или включите существующую, чтобы получать рекомендации."
          action={
            <Link href="/cards/new" className={btn.primary}>
              <PlusIcon size={20} />
              Добавить карту
            </Link>
          }
        />
      ) : null}

      {/* 1. Where */}
      <Section title="Где покупаете?" className="mt-2">
        <label className="relative block">
          <span className="sr-only">Поиск магазина</span>
          <SearchIcon
            size={20}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск магазина или категории"
            className="h-[52px] w-full rounded-[14px] bg-surface pr-4 pl-11 text-[16px] shadow-soft ring-1 ring-line outline-none placeholder:text-muted focus:ring-2 focus:ring-primary"
            autoComplete="off"
          />
        </label>

        <div className="mt-3">
          {merchants.error && !merchants.data ? (
            <ErrorState
              error={merchants.error}
              onRetry={merchants.reload}
              title="Не удалось загрузить магазины"
              compact
            />
          ) : !merchants.data ? (
            <LoadingBlock>
              <div className="flex flex-wrap gap-2">
                {[96, 120, 88, 140, 104, 92, 128].map((w, i) => (
                  <div key={i} className="skeleton h-11 rounded-full" style={{ width: w }} aria-hidden="true" />
                ))}
              </div>
            </LoadingBlock>
          ) : filteredMerchants.length === 0 ? (
            <p className="rounded-2xl bg-surface-2 px-4 py-3 text-sm text-muted">
              Ничего не нашли. Выберите категорию вручную ниже.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Магазины">
              {visibleMerchants.map((m) => {
                const active = target?.kind === "merchant" && target.merchant.name === m.name;
                const cat = getCategory(m.category);
                return (
                  <button
                    key={m.name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => pickMerchant(m)}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-full pr-3.5 pl-3 text-[14px] font-semibold ring-1 transition-colors ${
                      active
                        ? "bg-primary text-primary-fg ring-primary"
                        : "bg-surface text-fg ring-line hover:bg-surface-2"
                    }`}
                  >
                    <CategoryGlyph id={cat.id} size={16} className={active ? "" : "text-muted"} />
                    {m.name}
                  </button>
                );
              })}
              {!query.trim() && filteredMerchants.length > MERCHANTS_COLLAPSED ? (
                <button
                  type="button"
                  onClick={() => setShowAllMerchants((v) => !v)}
                  className="inline-flex min-h-11 items-center rounded-full px-3.5 text-sm font-semibold text-accent hover:bg-accent-soft"
                  aria-expanded={showAllMerchants}
                >
                  {showAllMerchants ? "Свернуть" : `Ещё ${filteredMerchants.length - MERCHANTS_COLLAPSED}`}
                </button>
              ) : null}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setManualOpen((v) => !v)}
          aria-expanded={manualOpen || target?.kind === "category"}
          aria-controls="manual-category"
          className={`${btn.ghost} mt-2 -ml-3`}
        >
          {manualOpen || target?.kind === "category" ? "Скрыть категории" : "Выбрать категорию вручную"}
        </button>

        {manualOpen || target?.kind === "category" ? (
          <div id="manual-category" className="animate-fade-up mt-2 space-y-3">
            <div role="radiogroup" aria-label="Категория покупки" className="grid grid-cols-3 gap-2">
              {CATEGORIES.map((c) => {
                const active = target?.kind === "category" && target.category === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => pickCategory(c.id)}
                    className={`flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl px-1 py-2 text-center text-[12px] leading-tight font-semibold transition-colors ${
                      active ? "bg-accent-soft text-accent ring-2 ring-primary" : "bg-surface ring-1 ring-line hover:bg-surface-2"
                    }`}
                  >
                    <CategoryIcon id={c.id} size="sm" />
                    {c.name}
                  </button>
                );
              })}
            </div>
            {target?.kind === "category" ? (
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-muted">Название магазина (необязательно)</span>
                <input
                  value={customMerchant}
                  onChange={(e) => setCustomMerchant(e.target.value)}
                  maxLength={60}
                  placeholder={getCategory(target.category).name}
                  className="h-[52px] w-full rounded-[14px] bg-surface px-4 text-[16px] ring-1 ring-line outline-none placeholder:text-muted focus:ring-2 focus:ring-primary"
                />
              </label>
            ) : null}
          </div>
        ) : null}
      </Section>

      {/* 2. Amount */}
      <Section title="Сумма" className="mt-6">
        <Surface className="px-5 py-4">
          <label htmlFor="amount" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-muted">
            {category ? (
              <>
                <CategoryGlyph id={category} size={16} className="text-accent" />
                {getCategory(category).name}
              </>
            ) : (
              "Сумма покупки"
            )}
          </label>
          <div className="mt-1 flex items-baseline gap-2">
            <input
              id="amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              placeholder="0"
              value={amountText}
              onChange={(e) => {
                setAmountText(sanitizeAmountInput(e.target.value));
                setPayError(null);
              }}
              aria-invalid={amountTooBig}
              aria-describedby="amount-hint"
              className="num display w-full min-w-0 bg-transparent text-[44px] leading-tight font-bold outline-none placeholder:text-muted/40"
            />
            <span className="display text-[34px] font-bold text-muted/70" aria-hidden="true">
              ₽
            </span>
          </div>
          <p id="amount-hint" className={`mt-1 text-sm ${amountTooBig ? "text-danger" : "text-muted"}`}>
            {amountTooBig ? `Максимум ${formatMoney(MAX_AMOUNT)}` : "Копейки — через запятую"}
          </p>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {QUICK_AMOUNTS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setAmountText(String(v))}
                className="num min-h-11 rounded-full bg-surface-2 px-1 text-[14px] font-semibold whitespace-nowrap transition-colors hover:bg-surface-3"
              >
                {formatMoney(v)}
              </button>
            ))}
          </div>
        </Surface>
      </Section>

      {/* 3. Recommendation */}
      <Section title="Рекомендация" className="mt-6">
        <div aria-live="polite" aria-busy={recPending}>
          {!category || !amountValid ? (
            <div className="flex items-center gap-3 rounded-surface bg-surface-2 px-4 py-4 text-sm text-muted">
              <SparkleIcon size={22} className="shrink-0 text-accent" />
              {!category && !amountValid
                ? "Выберите магазин и введите сумму — покажем, какой картой выгоднее платить."
                : !category
                  ? "Выберите магазин или категорию."
                  : "Введите сумму покупки."}
            </div>
          ) : rec.error && !recPending ? (
            <ErrorState error={rec.error} onRetry={rec.reload} title="Не удалось получить рекомендацию" compact />
          ) : !recData ? (
            <LoadingBlock label="Подбираем карту…">
              <Skeleton className="h-[220px] rounded-surface" />
              <Skeleton className="mt-3 h-[72px] rounded-surface" />
            </LoadingBlock>
          ) : !best ? (
            <NoCards />
          ) : (
            <div className={`transition-opacity ${recPending || recStale ? "opacity-60" : ""}`}>
              <BestCard option={best} isSelected={!isOverride} onSelect={() => setOverrideId(null)} />
              {options.length > 1 ? (
                <div className="mt-4">
                  <h3 className="mb-2 text-sm font-semibold text-muted">Другие карты</h3>
                  <div role="radiogroup" aria-label="Выбор карты для оплаты" className="space-y-2">
                    {options.slice(1).map((o) => (
                      <OptionRow
                        key={o.card.id}
                        option={o}
                        best={best}
                        selected={selected?.card.id === o.card.id}
                        onSelect={() => setOverrideId(o.card.id)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </Section>

      {/* 4. Pay */}
      {selected && category && amountValid ? (
        <div
          className="sticky z-30 -mx-4 mt-4 bg-gradient-to-t from-bg from-70% to-transparent px-4 pt-5 pb-3"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + var(--tabbar-h) + 12px)" }}
        >
          {payError ? (
            <div className="mb-3">
              {payError instanceof ApiError && payError.status === 409 ? (
                <NoCards />
              ) : (
                <FormError error={payError} />
              )}
            </div>
          ) : null}
          {isOverride && best ? (
            <div className="mb-2 rounded-2xl bg-surface shadow-soft">
              <p className="rounded-2xl bg-warning-soft px-4 py-2.5 text-sm font-medium text-warning">
                Вы выбрали не лучшую карту: на <Money value={best.reward - selected.reward} forceDecimals /> меньше
              </p>
            </div>
          ) : null}
          <button
            type="button"
            onClick={onPay}
            disabled={paying || recPending || recStale}
            aria-busy={paying}
            className={`${btn.primary} min-h-14 w-full text-[17px]`}
          >
            {paying ? (
              "Проводим оплату…"
            ) : (
              <>
                <span className="min-w-0 truncate">Оплатить картой {selected.card.name}</span>
                <span className="num shrink-0 font-medium opacity-80">· {formatMoney(amount)}</span>
              </>
            )}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function PaySuccess({ done, onNew }: { done: Done; onNew: () => void }) {
  const { transaction: tx, recommendation } = done.result;
  const missed = Math.max(0, Math.round((tx.best_reward - tx.reward) * 100) / 100);
  const bestName = recommendation.best?.card.name;
  const cat = getCategory(tx.category);
  const card = recommendation.options.find((o) => o.card.id === tx.card_id)?.card;
  const units = card ? formatUnits(tx.reward, card.reward_type, card.point_value) : null;

  return (
    <div className="animate-fade-up flex min-h-[70dvh] flex-col pt-6" role="status" aria-live="polite">
      <div className="flex flex-col items-center text-center">
        <span className="animate-pop flex h-20 w-20 items-center justify-center rounded-full bg-success text-white shadow-card dark:text-[#04140d]">
          <CheckIcon size={40} strokeWidth={2.6} />
        </span>
        <h1 className="display mt-5 text-[26px] font-bold">Оплата прошла</h1>
        <p className="mt-1.5 flex max-w-full items-center gap-2 text-muted">
          <CategoryIcon id={cat.id} size="xs" />
          <span className="min-w-0 truncate">{tx.merchant}</span>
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
              {bestName ? `Карта «${bestName}»` : "Лучшая карта"} дала бы{" "}
              <Money value={tx.best_reward} forceDecimals />.
              {done.overridden ? " Вы выбрали другую карту вручную." : ""}
            </p>
          </div>
        ) : (
          <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1.5 text-sm font-semibold text-success">
            <CheckIcon size={16} /> Оптимальный выбор
          </p>
        )}
      </Surface>

      <div className="mt-auto grid gap-3 pt-8">
        <button type="button" onClick={onNew} className={btn.primary}>
          Новый платёж
        </button>
        <Link href="/" className={btn.secondary}>
          На главную
        </Link>
      </div>
    </div>
  );
}

export default withPageTransition(ManualPayPage);
