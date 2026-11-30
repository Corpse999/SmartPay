"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { BleRadar, EXPIRY_WARNING_MS, merchantAddress, MerchantAvatar, remainingMs } from "@/components/ble/common";
import { AlertIcon, ChevronLeftIcon, ChevronRightIcon, KeyboardIcon } from "@/components/icons";
import { BleBadge, btn, iconBtn, Money } from "@/components/ui";
import { ApiError, errorMessage, isAbortError, api } from "@/lib/api";
import { formatCountdown, plural } from "@/lib/format";
import { usePageVisible, useSecondNow } from "@/lib/hooks";
import type { NearbyInvoice } from "@/lib/types";

/** Pause between "scans" (the next request starts this long after the previous one settled). */
const POLL_INTERVAL_MS = 1500;
/** A scan that takes longer is aborted and reported as a non-blocking error; polling goes on. */
const POLL_TIMEOUT_MS = 8000;

/**
 * "Bluetooth" terminal search. The radio part is simulated: the bank backend is polled for bills
 * waiting on terminals nearby (docs/BLE_PAY.md). Polling runs only while this component is mounted
 * and the tab is visible; effects are torn down when the route is hidden by Activity.
 *
 * Exactly one bill that the user hasn't backed out of yet opens right away (`auto = true`);
 * otherwise the bills are listed under «Терминалы рядом».
 */
export function BleSearch({
  dismissed,
  onSelect,
}: {
  /** Bills the user has already left: they are listed but never opened automatically. */
  dismissed: readonly string[];
  onSelect: (invoice: NearbyInvoice, auto: boolean) => void;
}) {
  const visible = usePageVisible();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [invoices, setInvoices] = useState<NearbyInvoice[]>([]);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => headingRef.current?.focus({ preventScroll: true }), []);

  /** Returns true when a bill was opened and polling must stop. */
  const onScan = useEffectEvent((list: NearbyInvoice[]): boolean => {
    setError(null);
    if (list.length === 1 && !dismissed.includes(list[0].invoice_id)) {
      onSelect(list[0], true);
      return true;
    }
    setInvoices(list);
    return false;
  });
  const onScanError = useEffectEvent((err: unknown) => setError(err));

  useEffect(() => {
    if (!visible) return;
    let stopped = false;
    let ctrl: AbortController | null = null;
    let nextTimer: number | undefined;

    async function scan() {
      const current = new AbortController();
      ctrl = current;
      let timedOut = false;
      const timeout = window.setTimeout(() => {
        timedOut = true;
        current.abort();
      }, POLL_TIMEOUT_MS);
      try {
        const list = await api.nearby(current.signal);
        if (stopped) return;
        if (onScan(Array.isArray(list) ? list : [])) return;
      } catch (err) {
        if (stopped) return;
        if (timedOut) onScanError(new ApiError(0, "Терминал не ответил вовремя."));
        else if (!isAbortError(err)) onScanError(err);
      } finally {
        window.clearTimeout(timeout);
      }
      if (!stopped) nextTimer = window.setTimeout(scan, POLL_INTERVAL_MS);
    }

    void scan();
    return () => {
      stopped = true;
      ctrl?.abort();
      window.clearTimeout(nextTimer);
    };
  }, [visible]);

  const found = invoices.length > 0;

  return (
    <div className="animate-fade-up flex min-h-[70dvh] flex-col">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-1 pb-5">
        <div className="justify-self-start">
          <Link href="/" aria-label="На главную" className={iconBtn}>
            <ChevronLeftIcon size={22} />
          </Link>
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

      <p className="sr-only" role="status" aria-live="polite">
        {found
          ? `Найдено: ${invoices.length} ${plural(invoices.length, "терминал", "терминала", "терминалов")}`
          : "Ищем терминал рядом"}
      </p>

      {found ? (
        <TerminalList invoices={invoices} onSelect={(inv) => onSelect(inv, false)} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-2 py-6 text-center">
          <BleRadar />
          <p className="display mt-6 text-[24px] font-bold">Ищем терминал рядом…</p>
          <p className="mt-2 max-w-[300px] text-[15px] leading-snug text-muted">
            Попросите кассира выставить счёт и держите телефон рядом с терминалом
          </p>
        </div>
      )}

      {error ? <ScanError error={error} /> : null}

      <div className="mt-auto pt-6">
        <Link href="/pay/manual" className={`${btn.secondary} w-full`}>
          <KeyboardIcon size={20} />
          Ввести вручную
        </Link>
      </div>
    </div>
  );
}

function ScanError({ error }: { error: unknown }) {
  const offline = error instanceof ApiError && error.status === 0;
  return (
    <div role="status" className="mt-4 flex gap-3 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning">
      <AlertIcon size={20} className="mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">{offline ? "Нет связи" : "Не удаётся найти терминал"}</p>
        <p className="mt-0.5 whitespace-pre-line text-fg/85">{errorMessage(error)}</p>
        <p className="mt-0.5 text-fg/70">Продолжаем поиск…</p>
      </div>
    </div>
  );
}

function TerminalList({
  invoices,
  onSelect,
}: {
  invoices: NearbyInvoice[];
  onSelect: (invoice: NearbyInvoice) => void;
}) {
  const now = useSecondNow();
  return (
    <section aria-labelledby="ble-nearby-title" className="animate-fade-up">
      <div className="flex items-center gap-3 rounded-surface bg-surface px-4 py-3 shadow-soft ring-1 ring-line">
        <BleRadar size="sm" />
        <div className="min-w-0">
          <h2 id="ble-nearby-title" className="text-lg font-semibold tracking-tight">
            Терминалы рядом
          </h2>
          <p className="text-[13px] text-muted">Выберите счёт для оплаты · поиск продолжается</p>
        </div>
      </div>
      <ul className="mt-3 space-y-2">
        {invoices.map((inv) => {
          const left = remainingMs(inv, now);
          const address = merchantAddress(inv.merchant);
          return (
            <li key={inv.invoice_id}>
              <button
                type="button"
                onClick={() => onSelect(inv)}
                className="flex min-h-[68px] w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left shadow-soft ring-1 ring-line transition-colors hover:bg-surface-2 active:scale-[0.99]"
              >
                <MerchantAvatar name={inv.merchant.name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{inv.merchant.name}</span>
                  <span className="num block truncate text-[13px] text-muted">
                    Заказ № {inv.order_number}
                    {address ? ` · ${address}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-semibold">
                    <Money value={inv.amount} />
                  </span>
                  {left !== null ? (
                    <span
                      className={`num block text-[12px] font-medium ${
                        left <= EXPIRY_WARNING_MS ? "text-warning" : "text-muted"
                      }`}
                    >
                      {left > 0 ? `ещё ${formatCountdown(left)}` : "истёк"}
                    </span>
                  ) : null}
                </span>
                <ChevronRightIcon size={20} className="shrink-0 text-muted" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
