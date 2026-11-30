"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CardThumb } from "@/components/BankCard";
import { BestCard, NoCards, OptionRow } from "@/components/CardOptions";
import { CategoryGlyph } from "@/components/CategoryIcon";
import { DetailRow, EXPIRY_WARNING_MS, merchantAddress, MerchantAvatar, remainingMs } from "@/components/ble/common";
import { AlertIcon, BluetoothIcon, ChevronDownIcon, ChevronLeftIcon } from "@/components/icons";
import { BleBadge, btn, FormError, iconBtn, Money, Spinner, Surface } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { getCategory } from "@/lib/categories";
import { formatCountdown, formatDateTime, formatMoney } from "@/lib/format";
import { useSecondNow } from "@/lib/hooks";
import type { CardOption, NearbyInvoice, PaymentResult } from "@/lib/types";

/** After the bill expires the sheet returns to the terminal search on its own after this delay. */
const EXPIRED_RETURN_MS = 4000;

/**
 * Payment sheet for a bill found nearby: merchant, bill details, amount, countdown, card choice
 * (ranking arrives with the bill) and the pay button.
 */
export function BleConfirm({
  invoice,
  onBack,
  onExpired,
  onPaid,
}: {
  invoice: NearbyInvoice;
  /** Back to the terminal search (also used after a definite «bill is gone» error). */
  onBack: () => void;
  /** The bill's lifetime ran out while nothing was in flight. */
  onExpired: () => void;
  onPaid: (result: PaymentResult, overridden: boolean) => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [overrideId, setOverrideId] = useState<number | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  // Synchronous guard against double taps (state updates only apply after re-render).
  const payingRef = useRef(false);
  const [payError, setPayError] = useState<unknown>(null);

  useEffect(() => headingRef.current?.focus({ preventScroll: true }), []);

  const now = useSecondNow();
  const left = remainingMs(invoice, now);

  const { recommendation } = invoice;
  const options = recommendation.options;
  const best = recommendation.best;
  const selected: CardOption | null = options.find((o) => o.card.id === overrideId) ?? best;
  const isOverride = !!selected && !!best && selected.card.id !== best.card.id;
  const others = best ? options.filter((o) => o.card.id !== best.card.id) : [];
  const noCards = !best;

  const errorKind = payError ? classifyPayError(payError) : null;
  // Outcome unknown (network / gateway): the payment may have gone through — no blind retry.
  const outcomeUnknown = errorKind === "unknown_outcome";
  // An in-flight payment is never interrupted by the countdown: the bank decides.
  const expired = left !== null && left <= 0 && !paying && !outcomeUnknown;
  // While paying (or after an unknown outcome / expiry) the sheet is frozen.
  const locked = paying || outcomeUnknown || expired;

  const returnAfterExpiry = useEffectEvent(() => onExpired());
  useEffect(() => {
    if (!expired) return;
    const t = window.setTimeout(returnAfterExpiry, EXPIRED_RETURN_MS);
    return () => window.clearTimeout(t);
  }, [expired]);

  async function onPay() {
    if (!selected || locked || payingRef.current) return;
    payingRef.current = true;
    setPaying(true);
    setPayError(null);
    try {
      const result = await api.payBle({
        invoice_id: invoice.invoice_id,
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
  const hidePayButton =
    expired || outcomeUnknown || errorKind === "no_cards" || errorKind === "invoice_gone";

  return (
    <div className="animate-fade-up">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-1 pb-5">
        <div className="justify-self-start">
          <button
            type="button"
            onClick={onBack}
            disabled={paying}
            aria-label="Назад к поиску терминала"
            className={iconBtn}
          >
            <ChevronLeftIcon size={22} />
          </button>
        </div>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="display text-center text-[26px] leading-tight font-bold outline-none"
        >
          Оплата
        </h1>
        <BleBadge showLabel className="min-h-8 justify-self-end rounded-full px-3 text-[12px]" />
      </header>

      <InvoiceSheet invoice={invoice} left={left} />

      {/* Card */}
      <section className="mt-8" aria-labelledby="ble-card-title">
        <h2 id="ble-card-title" className="display mb-3 text-[20px] leading-tight font-bold">
          Карта для оплаты
        </h2>
        {noCards ? (
          <NoCards />
        ) : (
          <fieldset
            disabled={locked}
            aria-label="Выбор карты"
            className={`m-0 min-w-0 border-0 p-0 transition-opacity ${expired ? "opacity-60" : ""}`}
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
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setOthersOpen((v) => !v)}
                  aria-expanded={othersOpen}
                  aria-controls="ble-other-cards"
                  className="flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl px-1 text-[15px] font-semibold text-accent"
                >
                  <span>
                    Другие карты <span className="font-medium text-muted">· {others.length}</span>
                  </span>
                  <ChevronDownIcon size={20} className={`transition-transform ${othersOpen ? "rotate-180" : ""}`} />
                </button>
                {othersOpen ? (
                  <div
                    id="ble-other-cards"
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
        )}
      </section>

      {/* Pay: sticky panel above the tab bar */}
      <div
        className="sticky z-30 -mx-4 mt-4 bg-gradient-to-t from-bg from-75% to-transparent px-4 pt-6 pb-3"
        style={{ bottom: "calc(env(safe-area-inset-bottom) + var(--tabbar-h) + 12px)" }}
      >
        {expired ? (
          <div role="alert" className="mb-3 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning shadow-soft">
            <p className="font-semibold">Счёт истёк</p>
            <p className="mt-0.5 text-fg/85">Попросите кассира выставить счёт заново. Возвращаемся к поиску…</p>
            <button type="button" onClick={onExpired} className={`${btn.secondary} mt-3 w-full`}>
              <BluetoothIcon size={20} />
              Искать снова
            </button>
          </div>
        ) : payError ? (
          <PayErrorBlock error={payError} kind={errorKind ?? "other"} onSearchAgain={onBack} />
        ) : null}
        {isOverride && missed > 0 && !hidePayButton ? (
          <div className="mb-2 rounded-2xl bg-surface shadow-soft">
            <p className="rounded-2xl bg-warning-soft px-4 py-2.5 text-sm font-medium text-warning" role="status">
              Вы получите на <Money value={missed} forceDecimals /> меньше, чем с картой «{best?.card.name}»
            </p>
          </div>
        ) : null}
        {selected && !paying && !hidePayButton ? (
          <div className="mb-2 flex items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 shadow-soft ring-1 ring-line">
            <CardThumb color={selected.card.color} payment_system={selected.card.payment_system} />
            <p className="min-w-0 flex-1 truncate text-[14px]">
              <span className="font-semibold">Картой {selected.card.name}</span>{" "}
              <span className="text-muted">•• {selected.card.last4}</span>
            </p>
            <span className="shrink-0 text-[14px] font-semibold text-success">
              <Money value={selected.reward} sign="+" forceDecimals />
            </span>
          </div>
        ) : null}
        {hidePayButton || noCards ? null : (
          <button
            type="button"
            onClick={onPay}
            disabled={!selected || paying}
            aria-busy={paying}
            className={`${btn.primary} min-h-14 w-full text-[17px]`}
          >
            {paying ? (
              <>
                <Spinner />
                Оплачиваем…
              </>
            ) : (
              <>
                <span>{errorKind === "retry" ? "Повторить оплату" : "Оплатить"}</span>
                <span className="num">{formatMoney(invoice.amount)}</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

/** Merchant block, amount hero and bill details, styled like a bank payment confirmation. */
function InvoiceSheet({ invoice, left }: { invoice: NearbyInvoice; left: number | null }) {
  const { merchant } = invoice;
  const cat = getCategory(invoice.category);
  const address = merchantAddress(merchant);
  const createdAt = formatDateTime(invoice.created_at);
  return (
    <>
      <div className="flex flex-col items-center pt-2 text-center">
        <MerchantAvatar name={merchant.name} size="lg" />
        <p className="mt-3 max-w-full text-[19px] leading-snug font-semibold break-words">{merchant.name}</p>
        <p className="mt-0.5 max-w-full truncate text-[13px] text-muted">{merchant.legal_name}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-surface px-2.5 text-[12px] font-semibold shadow-soft ring-1 ring-line">
            <CategoryGlyph id={cat.id} size={14} className="text-accent" />
            {cat.name}
          </span>
          <span className="num inline-flex min-h-7 items-center rounded-full bg-surface px-2.5 text-[12px] font-semibold text-muted shadow-soft ring-1 ring-line">
            MCC {merchant.mcc}
          </span>
        </div>

        <p className="mt-7 text-[14px] font-medium text-muted">К оплате</p>
        <p className="display mt-1 text-[48px] leading-none font-bold">
          <Money value={invoice.amount} />
        </p>
        <Countdown left={left} />
      </div>

      <Surface className="mt-6 overflow-hidden">
        <dl className="divide-y divide-line px-4 text-[14px]">
          {invoice.purpose ? <DetailRow label="Назначение" value={invoice.purpose} /> : null}
          <DetailRow label="ИНН" value={merchant.inn} mono />
          <DetailRow label="Заказ" value={`№ ${invoice.order_number}`} mono />
          <DetailRow label="Терминал" value={`№ ${merchant.terminal_id}`} mono />
          {address ? <DetailRow label="Адрес" value={address} /> : null}
          {createdAt ? <DetailRow label="Выставлен" value={createdAt} /> : null}
        </dl>
        <p className="flex items-center gap-2 border-t border-line bg-surface-2/60 px-4 py-2.5 text-[12px] text-muted">
          <BluetoothIcon size={15} className="shrink-0 text-accent" />
          Счёт получен от терминала рядом по Bluetooth
        </p>
      </Surface>
    </>
  );
}

function Countdown({ left }: { left: number | null }) {
  if (left === null) return null;
  if (left <= 0) {
    return (
      <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-3 py-1 text-[13px] font-semibold text-danger">
        <AlertIcon size={15} />
        Счёт истёк
      </p>
    );
  }
  const urgent = left <= EXPIRY_WARNING_MS;
  return (
    // role="timer" is not announced on every tick (implicit aria-live="off").
    <p
      role="timer"
      className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium ${
        urgent ? "bg-warning-soft text-warning" : "bg-surface text-muted shadow-soft ring-1 ring-line"
      }`}
    >
      Счёт действителен ещё <span className="num font-semibold">{formatCountdown(left)}</span>
    </p>
  );
}

type PayErrorKind = "no_cards" | "invoice_gone" | "unknown_outcome" | "retry" | "other";

/** Maps a /api/ble/pay error to what the user can do next (contract: docs/BLE_PAY.md, section 2). */
function classifyPayError(err: unknown): PayErrorKind {
  // Anything that is not a recognised HTTP error (incl. an unreadable 2xx body) leaves the outcome unknown.
  if (!(err instanceof ApiError)) return "unknown_outcome";
  if (err.status >= 200 && err.status < 300) return "unknown_outcome";
  const msg = err.message.toLowerCase();
  // 409 is shared by «Нет активных карт» and «Счёт оплачен / отменён / истёк» — tell them apart by the text.
  if (err.status === 409) return /карт/.test(msg) ? "no_cards" : "invoice_gone";
  // 404 is either «Счёт не найден» (gone) or «Карта не найдена» (pick another card).
  if (err.status === 404) return /сч[её]т/.test(msg) ? "invoice_gone" : "other";
  // Retryable: the bank refused before charging («Сервис временно занят, повторите попытку»).
  if (err.status === 503) return "retry";
  // Definite gateway refusal before charging («Платёжный терминал недоступен»): safe to retry.
  if (err.status === 502 && !/уточняется/.test(msg)) return "retry";
  // No response / gateway failure: the payment may have been made («статус платежа уточняется»).
  if (err.status === 0 || err.status >= 500) return "unknown_outcome";
  return "other";
}

function PayErrorBlock({
  error,
  kind,
  onSearchAgain,
}: {
  error: unknown;
  kind: PayErrorKind;
  onSearchAgain: () => void;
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
      <div role="alert" className="mb-3 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning shadow-soft">
        <p className="font-semibold">Не удалось подтвердить оплату</p>
        <p className="mt-0.5 text-fg/85">Платёж мог пройти. Проверьте историю операций, прежде чем платить снова.</p>
        <Link href="/history" className={`${btn.secondary} mt-3 w-full`}>
          Открыть историю операций
        </Link>
      </div>
    );
  }
  return (
    <div className="mb-3 space-y-2">
      <FormError error={error} />
      {kind === "invoice_gone" ? (
        <button type="button" onClick={onSearchAgain} className={`${btn.secondary} w-full`}>
          <BluetoothIcon size={20} />
          Искать снова
        </button>
      ) : null}
    </div>
  );
}
