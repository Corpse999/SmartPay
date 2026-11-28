"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { AlertIcon, CardsIcon, ChevronLeftIcon, QrIcon } from "@/components/icons";
import { QrConfirm, QrConfirmSkeleton } from "@/components/qr/QrConfirm";
import { QrScanner } from "@/components/qr/QrScanner";
import { QrSuccess } from "@/components/qr/QrSuccess";
import { btn } from "@/components/ui";
import { ApiError, errorMessage, isAbortError, api } from "@/lib/api";
import type { PaymentResult, QrResolve } from "@/lib/types";

/** SBP QR payment: scan → resolving → confirm (→ paying) → success / error. */
type Phase =
  | { name: "scan" }
  | { name: "resolving" }
  | { name: "confirm"; qr: QrResolve; seq: number }
  | { name: "error"; error: unknown }
  | { name: "success"; qr: QrResolve; result: PaymentResult; overridden: boolean };

/** Resolve requests that take longer are treated as a network failure. */
const RESOLVE_TIMEOUT_MS = 15_000;

export default function PayPage() {
  const [phase, setPhase] = useState<Phase>({ name: "scan" });
  const resolveCtrl = useRef<AbortController | null>(null);
  // Identifies the current confirm screen: a late payment response for another one is ignored.
  const seqRef = useRef(0);

  // With Cache Components the route is hidden (not unmounted) on navigation: abort the pending
  // resolve and start from the scanner next time. A scanned QR is a one-off intent (it may expire).
  useLayoutEffect(
    () => () => {
      resolveCtrl.current?.abort();
      resolveCtrl.current = null;
      seqRef.current += 1;
      setPhase({ name: "scan" });
    },
    [],
  );

  async function resolve(payload: string) {
    resolveCtrl.current?.abort();
    const ctrl = new AbortController();
    resolveCtrl.current = ctrl;
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, RESOLVE_TIMEOUT_MS);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(30);
    setPhase({ name: "resolving" });
    window.scrollTo({ top: 0 });
    try {
      const qr = await api.resolveQr(payload, ctrl.signal);
      if (!ctrl.signal.aborted) {
        seqRef.current += 1;
        setPhase({ name: "confirm", qr, seq: seqRef.current });
      }
    } catch (err) {
      if (timedOut) {
        setPhase({
          name: "error",
          error: new ApiError(0, "Сервер не ответил вовремя. Проверьте подключение и попробуйте ещё раз."),
        });
        return;
      }
      if (ctrl.signal.aborted || isAbortError(err)) return;
      setPhase({ name: "error", error: err });
    } finally {
      window.clearTimeout(timer);
      if (resolveCtrl.current === ctrl) resolveCtrl.current = null;
    }
  }

  function scanAgain() {
    resolveCtrl.current?.abort();
    seqRef.current += 1;
    setPhase({ name: "scan" });
    window.scrollTo({ top: 0 });
  }

  function onPaid(seq: number, qr: QrResolve, result: PaymentResult, overridden: boolean) {
    // Ignore a response that arrives after the user left this confirm screen.
    if (seq !== seqRef.current) return;
    setPhase((p) =>
      p.name === "confirm" && p.seq === seq && p.qr.qrc_id === qr.qrc_id
        ? { name: "success", qr, result, overridden }
        : p,
    );
    window.scrollTo({ top: 0 });
  }

  switch (phase.name) {
    case "scan":
      return <QrScanner onDetected={resolve} />;
    case "resolving":
      return (
        <div className="animate-fade-up">
          <QrConfirmSkeleton />
          <button type="button" onClick={scanAgain} className={`${btn.secondary} mt-4 w-full`}>
            Отмена
          </button>
        </div>
      );
    case "error":
      return <ResolveError error={phase.error} onRetry={scanAgain} />;
    case "confirm": {
      const { qr, seq } = phase;
      return (
        <QrConfirm
          key={seq}
          qr={qr}
          onBack={scanAgain}
          onPaid={(result, overridden) => onPaid(seq, qr, result, overridden)}
        />
      );
    }
    case "success":
      return <QrSuccess qr={phase.qr} result={phase.result} overridden={phase.overridden} onNew={scanAgain} />;
  }
}

function errorTitle(error: unknown): string {
  if (!(error instanceof ApiError)) return "Не удалось обработать QR-код";
  switch (error.status) {
    case 0:
      return "Нет соединения";
    case 422:
      return "Это не QR-код СБП";
    case 404:
      return "QR-код не найден";
    case 409:
      return "QR-код недействителен";
    case 502:
    case 503:
    case 504:
      return "Сервис СБП недоступен";
    default:
      return "Не удалось обработать QR-код";
  }
}

function errorHint(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 422) return "Отсканируйте QR-код для оплаты через СБП — он есть на кассе, в счёте или на экране терминала.";
  if (error.status === 409) return "Попросите продавца сформировать новый QR-код.";
  if (error.status === 0 || error.status >= 500) return "Попробуйте ещё раз через минуту.";
  return null;
}

function ResolveError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const title = errorTitle(error);
  const message = errorMessage(error);
  const hint = errorHint(error);
  return (
    <div className="animate-fade-up flex min-h-[70dvh] flex-col">
      <header className="flex items-center gap-2 pt-2 pb-4">
        <Link
          href="/"
          aria-label="На главную"
          className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg transition-colors hover:bg-surface-2"
        >
          <ChevronLeftIcon />
        </Link>
        <p className="text-[22px] leading-tight font-bold tracking-tight">Оплата по QR</p>
      </header>

      <div role="alert" className="flex flex-1 flex-col items-center justify-center px-2 text-center">
        <span className="animate-pop flex h-20 w-20 items-center justify-center rounded-full bg-danger-soft text-danger">
          <AlertIcon size={38} />
        </span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">{title}</h1>
        {message && message !== title ? (
          <p className="mt-2 text-[15px] whitespace-pre-line text-fg/85">{message}</p>
        ) : null}
        {hint ? <p className="mt-2 max-w-[340px] text-sm text-muted">{hint}</p> : null}
      </div>

      <div className="grid gap-3 pt-8">
        <button type="button" onClick={onRetry} className={btn.primary} autoFocus>
          <QrIcon size={20} />
          Сканировать снова
        </button>
        <Link href="/pay/manual" className={btn.secondary}>
          <CardsIcon size={20} />
          Оплата без QR
        </Link>
      </div>
    </div>
  );
}
