"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { BleConfirm } from "@/components/ble/BleConfirm";
import { BleSearch } from "@/components/ble/BleSearch";
import { BleSuccess } from "@/components/ble/BleSuccess";
import type { NearbyInvoice, PaymentResult } from "@/lib/types";
import { withPageTransition } from "@/components/PageTransition";

/**
 * Bluetooth payment (docs/BLE_PAY.md): search for a terminal nearby → (pick a bill) → payment sheet
 * (→ paying) → receipt. Bluetooth is simulated by polling the bank backend.
 */
type Phase =
  | { name: "search" }
  | { name: "confirm"; invoice: NearbyInvoice; seq: number }
  | { name: "success"; invoice: NearbyInvoice; result: PaymentResult; overridden: boolean };

function PayPage() {
  const [phase, setPhase] = useState<Phase>({ name: "search" });
  // Bills the user backed out of: still listed, but never opened automatically again.
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  // Remounts the search (fresh state) when the route comes back after being hidden.
  const [searchKey, setSearchKey] = useState(0);
  // Identifies the current payment sheet: a late payment response for another one is ignored.
  const seqRef = useRef(0);

  // With Cache Components the route is hidden (not unmounted) on navigation; effects (incl. the
  // polling) are torn down. Start from a fresh search next time: a bill is a one-off intent.
  useLayoutEffect(
    () => () => {
      seqRef.current += 1;
      setPhase({ name: "search" });
      setDismissed([]);
      setSearchKey((k) => k + 1);
    },
    [],
  );

  function openInvoice(invoice: NearbyInvoice, auto: boolean) {
    if (auto && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(30);
    seqRef.current += 1;
    setPhase({ name: "confirm", invoice, seq: seqRef.current });
    window.scrollTo({ top: 0 });
  }

  function backToSearch(leftInvoiceId?: string) {
    seqRef.current += 1;
    if (leftInvoiceId) {
      setDismissed((d) => (d.includes(leftInvoiceId) ? d : [...d, leftInvoiceId]));
    }
    setPhase({ name: "search" });
    window.scrollTo({ top: 0 });
  }

  function onPaid(seq: number, invoice: NearbyInvoice, result: PaymentResult, overridden: boolean) {
    // Ignore a response that arrives after the user left this payment sheet.
    if (seq !== seqRef.current) return;
    setPhase((p) =>
      p.name === "confirm" && p.seq === seq && p.invoice.invoice_id === invoice.invoice_id
        ? { name: "success", invoice, result, overridden }
        : p,
    );
    window.scrollTo({ top: 0 });
  }

  switch (phase.name) {
    case "search":
      return <BleSearch key={searchKey} dismissed={dismissed} onSelect={openInvoice} />;
    case "confirm": {
      const { invoice, seq } = phase;
      return (
        <BleConfirm
          key={seq}
          invoice={invoice}
          onBack={() => backToSearch(invoice.invoice_id)}
          onExpired={() => backToSearch(invoice.invoice_id)}
          onPaid={(result, overridden) => onPaid(seq, invoice, result, overridden)}
        />
      );
    }
    case "success":
      return (
        <BleSuccess
          invoice={phase.invoice}
          result={phase.result}
          overridden={phase.overridden}
          onNew={() => backToSearch(phase.invoice.invoice_id)}
        />
      );
  }
}

export default withPageTransition(PayPage);
