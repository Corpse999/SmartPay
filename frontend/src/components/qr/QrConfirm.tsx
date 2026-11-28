"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BestCard, NoCards, OptionRow } from "@/components/CardOptions";
import { ChevronDownIcon, ChevronLeftIcon, QrIcon, SparkleIcon } from "@/components/icons";
import { btn, ErrorState, FormError, LoadingBlock, Money, SbpBadge, Skeleton, Spinner, Surface } from "@/components/ui";
import { CARD_COLORS, cardColorClass } from "@/components/BankCard";
import { ApiError, api } from "@/lib/api";
import { getCategory } from "@/lib/categories";
import { formatMoney, parseDecimal, sanitizeAmountInput } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { CardOption, PaymentResult, QrMerchant, QrResolve, Recommendation } from "@/lib/types";

/** NSPK accepts 0.01 .. 1 000 000 ₽ per QR payment (docs/SBP_QR.md). */
const MAX_QR_AMOUNT = 1_000_000;

export function QrConfirm({
  qr,
  onBack,
  onPaid,
}: {
  qr: QrResolve;
  onBack: () => void;
  onPaid: (result: PaymentResult, overridden: boolean) => void;
}) {
  const isStatic = qr.qr_type === "static" || qr.amount === null;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [amountText, setAmountText] = useState("");
  const [overrideId, setOverrideId] = useState<number | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  // Synchronous guard against double taps (state updates only apply after re-render).
  const payingRef = useRef(false);
  const [payError, setPayError] = useState<unknown>(null);

  // Static QR focuses the amount input instead (autoFocus).
  useEffect(() => {
    if (!isStatic) headingRef.current?.focus();
  }, [isStatic]);

  const amount = isStatic ? parseDecimal(amountText) : (qr.amount ?? NaN);
  const amountValid = Number.isFinite(amount) && amount > 0 && amount <= MAX_QR_AMOUNT;
  const amountTooBig = Number.isFinite(amount) && amount > MAX_QR_AMOUNT;

  // Dynamic QR comes with a ranking; a static one (or a missing ranking) is ranked via /recommend.
  const needsFetch = isStatic || !qr.recommendation;
  const currentKey = needsFetch && amountValid ? String(amount) : null;
  const debouncedKey = useDebounced(currentKey, 300);
  const effectiveKey = currentKey !== null && (debouncedKey === currentKey || !isStatic) ? currentKey : null;
  const rec = useApi<Recommendation>(
    effectiveKey ? `qr-rec:${qr.category}:${effectiveKey}` : null,
    (signal) => api.recommend({ amount: Number(effectiveKey), category: qr.category }, signal),
    { keepPrevious: true },
  );
  const recPending = currentKey !== null && (effectiveKey === null || rec.loading);
  const recData: Recommendation | undefined = needsFetch
    ? currentKey !== null
      ? rec.data
      : undefined
    : (qr.recommendation ?? undefined);
  const recStale = !!recData && Math.abs(recData.amount - amount) > 0.001;

  const options = recData?.options ?? [];
  const best = recData?.best ?? null;
  const selected: CardOption | null = options.find((o) => o.card.id === overrideId) ?? best;
  const isOverride = !!selected && !!best && selected.card.id !== best.card.id;
  const others = best ? options.filter((o) => o.card.id !== best.card.id) : [];
  const noCards = !!recData && !best;

  async function onPay() {
    if (!selected || !amountValid || recStale || recPending || payingRef.current) return;
    payingRef.current = true;
    setPaying(true);
    setPayError(null);
    try {
      const result = await api.payQr({
        qrc_id: qr.qrc_id,
        ...(isStatic ? { amount: Math.round(amount * 100) / 100 } : {}),
        ...(isOverride ? { card_id: selected.card.id } : {}),
      });
      onPaid(result, isOverride);
    } catch (err) {
      setPayError(err);
    } finally {
      payingRef.current = false;
      setPaying(false);
    }
  }

  const missed = isOverride && best && selected ? Math.max(0, Math.round((best.reward - selected.reward) * 100) / 100) : 0;
  const errorKind = payError ? classifyPayError(payError) : null;
  // Outcome unknown (network / gateway): the payment may have gone through — no blind retry.
  const outcomeUnknown = errorKind === "unknown_outcome";
  // While paying (or after an unknown outcome) the form is frozen so the request can't be changed or abandoned.
  const locked = paying || outcomeUnknown;

  return (
    <div className="animate-fade-up">
      <header className="flex items-center gap-2 pt-2 pb-4">
        <button
          type="button"
          onClick={onBack}
          disabled={paying}
          aria-label="Сканировать другой QR-код"
          className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeftIcon />
        </button>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="min-w-0 flex-1 truncate text-[22px] leading-tight font-bold tracking-tight outline-none"
        >
          Оплата по QR
        </h1>
        <SbpBadge className="px-2 py-1 text-[12px]" />
      </header>

      <MerchantCard merchant={qr.merchant} category={qr.category} purpose={qr.purpose} />

      {/* Amount */}
      <Surface className="mt-3 px-5 py-4">
        {isStatic ? (
          <>
            <label htmlFor="qr-amount" className="text-sm font-medium text-muted">
              Сумма платежа
            </label>
            <div className="mt-1 flex items-baseline gap-2">
              <input
                id="qr-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                enterKeyHint="done"
                autoFocus
                placeholder="0"
                value={amountText}
                readOnly={locked}
                aria-readonly={locked}
                onChange={(e) => {
                  if (locked) return;
                  setAmountText(sanitizeAmountInput(e.target.value));
                  setPayError(null);
                  setOverrideId(null);
                }}
                aria-invalid={amountTooBig}
                aria-describedby="qr-amount-hint"
                className="num w-full min-w-0 bg-transparent text-[40px] leading-tight font-bold tracking-tight outline-none placeholder:text-muted/50"
              />
              <span className="text-[32px] font-bold text-muted" aria-hidden="true">
                ₽
              </span>
            </div>
            <p id="qr-amount-hint" className={`mt-1 text-sm ${amountTooBig ? "text-danger" : "text-muted"}`}>
              {amountTooBig ? `Максимум ${formatMoney(MAX_QR_AMOUNT)}` : "Многоразовый QR — сумму вводите вы"}
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-muted">Сумма к оплате</p>
            <p className="mt-1 text-[40px] leading-tight font-bold tracking-tight">
              <Money value={amount} />
            </p>
            <p className="mt-1 text-sm text-muted">Сумма указана продавцом</p>
          </>
        )}
      </Surface>

      {/* Card */}
      <section className="mt-6" aria-labelledby="qr-card-title">
        <h2 id="qr-card-title" className="mb-3 text-lg font-semibold tracking-tight">
          Карта для оплаты
        </h2>
        <div aria-live="polite" aria-busy={recPending}>
          {!amountValid ? (
            <div className="flex items-center gap-3 rounded-surface bg-surface-2 px-4 py-4 text-sm text-muted">
              <SparkleIcon size={22} className="shrink-0 text-accent" />
              Введите сумму — подберём карту с максимальным кэшбэком.
            </div>
          ) : rec.error && !recPending && needsFetch ? (
            <ErrorState error={rec.error} onRetry={rec.reload} title="Не удалось подобрать карту" compact />
          ) : !recData ? (
            <LoadingBlock label="Подбираем карту…">
              <Skeleton className="h-[220px] rounded-surface" />
            </LoadingBlock>
          ) : noCards ? (
            <NoCards />
          ) : best ? (
            <fieldset
              disabled={locked}
              aria-label="Выбор карты"
              className={`m-0 min-w-0 border-0 p-0 transition-opacity ${recPending || recStale ? "opacity-60" : ""}`}
            >
              <BestCard
                option={best}
                label="Лучший выбор"
                isSelected={!isOverride}
                onSelect={() => {
                  if (!locked) setOverrideId(null);
                }}
              />
              {others.length > 0 ? (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setOthersOpen((v) => !v)}
                    aria-expanded={othersOpen}
                    aria-controls="qr-other-cards"
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl px-1 text-sm font-semibold text-accent"
                  >
                    <span>
                      Другие карты <span className="text-muted">· {others.length}</span>
                    </span>
                    <ChevronDownIcon
                      size={20}
                      className={`transition-transform ${othersOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {othersOpen ? (
                    <div
                      id="qr-other-cards"
                      role="radiogroup"
                      aria-label="Выбор карты для оплаты"
                      className="animate-fade-up mt-1 space-y-2"
                    >
                      {others.map((o) => (
                        <OptionRow
                          key={o.card.id}
                          option={o}
                          best={best}
                          selected={selected?.card.id === o.card.id}
                          onSelect={() => {
                            if (!locked) setOverrideId(o.card.id);
                          }}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </fieldset>
          ) : null}
        </div>
      </section>

      {/* Pay */}
      {!noCards ? (
        <div className="sticky z-30 mt-6" style={{ bottom: "calc(env(safe-area-inset-bottom) + 84px)" }}>
          {payError ? <PayErrorBlock error={payError} kind={errorKind ?? "other"} onScanAgain={onBack} /> : null}
          {isOverride && missed > 0 && !outcomeUnknown ? (
            <div className="mb-2 rounded-2xl bg-surface shadow-soft">
              <p className="rounded-2xl bg-warning-soft px-4 py-2 text-sm font-medium text-warning" role="status">
                Вы получите на <Money value={missed} forceDecimals /> меньше, чем с картой «{best?.card.name}»
              </p>
            </div>
          ) : null}
          {outcomeUnknown || errorKind === "no_cards" || errorKind === "qr_gone" ? null : (
          <button
            type="button"
            onClick={onPay}
            disabled={!selected || !amountValid || paying || recPending || recStale}
            aria-busy={paying}
            className={`${btn.primary} min-h-14 w-full text-base shadow-card`}
          >
            {paying ? (
              <>
                <Spinner />
                Оплачиваем…
              </>
            ) : amountValid ? (
              <>
                <span>{errorKind === "retry" ? "Повторить оплату" : "Оплатить"}</span>
                <span className="num">{formatMoney(amount)}</span>
              </>
            ) : (
              "Введите сумму"
            )}
          </button>
          )}
          {selected && !paying && !outcomeUnknown ? (
            <p className="mt-2 truncate text-center text-[13px] text-muted">
              Картой {selected.card.name} •• {selected.card.last4}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type PayErrorKind = "no_cards" | "qr_gone" | "unknown_outcome" | "retry" | "other";

/** Maps a /api/qr/pay error to what the user can do next (contract: docs/SBP_QR.md). */
function classifyPayError(err: unknown): PayErrorKind {
  if (!(err instanceof ApiError)) return "other";
  const msg = err.message.toLowerCase();
  // 409 is shared by «нет активных карт» and «QR оплачен / истёк» — tell them apart by the text.
  if (err.status === 409) return /карт/.test(msg) ? "no_cards" : "qr_gone";
  if (err.status === 404) return /qr/.test(msg) ? "qr_gone" : "other";
  // Retryable: the bank refused before charging («Сервис временно занят, повторите попытку»).
  if (err.status === 503) return "retry";
  // No response / gateway failure: the payment may have been made («статус платежа уточняется»).
  if (err.status === 0 || err.status === 500 || err.status === 502 || err.status === 504) return "unknown_outcome";
  return "other";
}

function PayErrorBlock({
  error,
  kind,
  onScanAgain,
}: {
  error: unknown;
  kind: PayErrorKind;
  onScanAgain: () => void;
}) {
  if (kind === "no_cards") {
    return (
      <div className="mb-3">
        <NoCards />
      </div>
    );
  }
  if (kind === "unknown_outcome") {
    return (
      <div role="alert" className="mb-3 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning">
        <p className="font-semibold">Не удалось подтвердить оплату</p>
        <p className="mt-0.5 text-fg/85">
          Платёж мог пройти. Проверьте историю операций, прежде чем платить снова.
        </p>
        <Link href="/history" className={`${btn.secondary} mt-3 w-full`}>
          Открыть историю операций
        </Link>
      </div>
    );
  }
  return (
    <div className="mb-3 space-y-2">
      <FormError error={error} />
      {kind === "qr_gone" ? (
        <button type="button" onClick={onScanAgain} className={`${btn.secondary} w-full`}>
          <QrIcon size={20} />
          Сканировать снова
        </button>
      ) : null}
    </div>
  );
}

function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return cardColorClass(CARD_COLORS[h % CARD_COLORS.length]);
}

function MerchantCard({
  merchant,
  category,
  purpose,
}: {
  merchant: QrMerchant;
  category: string;
  purpose: string | null;
}) {
  const cat = getCategory(category);
  const initial = (merchant.name.trim()[0] ?? "?").toUpperCase();
  return (
    <Surface className="p-5">
      <div className="flex items-center gap-4">
        <span
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-bold text-white shadow-soft ${avatarColor(
            merchant.name,
          )}`}
          aria-hidden="true"
        >
          {initial}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-lg leading-snug font-semibold break-words">{merchant.name}</p>
          <p className="truncate text-[13px] text-muted">{merchant.legal_name}</p>
          <p className="num truncate text-[13px] text-muted">
            ИНН {merchant.inn}
            {merchant.city ? ` · ${merchant.city}` : ""}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-[13px] font-medium">
          <span aria-hidden="true">{cat.icon}</span>
          {cat.name}
        </span>
        <span className="num inline-flex min-h-8 items-center rounded-full bg-surface-2 px-3 text-[13px] font-medium text-muted">
          MCC {merchant.mcc}
        </span>
        <SbpBadge className="min-h-8 rounded-full px-3 text-[12px]" />
      </div>
      {purpose ? (
        <p className="mt-3 rounded-2xl bg-surface-2 px-4 py-2.5 text-sm">
          <span className="text-muted">Назначение: </span>
          <span className="break-words">{purpose}</span>
        </p>
      ) : null}
    </Surface>
  );
}

/** Skeleton shown while the QR is being resolved. */
export function QrConfirmSkeleton() {
  return (
    <LoadingBlock label="Получаем данные платежа…">
      <div className="flex items-center gap-2 pt-2 pb-4">
        <Skeleton className="h-11 w-11 rounded-full" />
        <Skeleton className="h-7 w-40" />
      </div>
      <Surface className="p-5">
        <div className="flex items-center gap-4">
          <Skeleton className="h-14 w-14 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-5 w-3/5" />
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3.5 w-2/5" />
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <Skeleton className="h-8 w-28 rounded-full" />
          <Skeleton className="h-8 w-20 rounded-full" />
        </div>
      </Surface>
      <Skeleton className="mt-3 h-[112px] rounded-surface" />
      <Skeleton className="mt-6 h-[220px] rounded-surface" />
      <p className="mt-4 text-center text-sm text-muted">Получаем данные платежа…</p>
    </LoadingBlock>
  );
}
