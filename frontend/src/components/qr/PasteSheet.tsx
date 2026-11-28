"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CloseIcon } from "@/components/icons";
import { btn } from "@/components/ui";
import { useIsClient } from "@/lib/hooks";
import { MAX_QR_PAYLOAD } from "@/lib/qr";

/**
 * Bottom sheet for pasting the link encoded in an SBP QR code (native modal <dialog>:
 * focus trap, Esc to close, inert background). The text is only handed to `onSubmit`.
 */
export function PasteSheet({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  /** Returns an error message if the text was rejected (shown in the sheet, which stays open). */
  onSubmit: (text: string) => string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isClient = useIsClient();
  // Clipboard read needs a secure context; decided after hydration to avoid a mismatch.
  const canReadClipboard = isClient && window.isSecureContext && !!navigator.clipboard?.readText;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // Close the modal if the component goes away while open (route hidden / phase change).
  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (text.length > MAX_QR_PAYLOAD) {
      setError(`Максимум ${MAX_QR_PAYLOAD} символов`);
      return;
    }
    if (!text.trim()) {
      setError("Вставьте ссылку из QR-кода");
      return;
    }
    setError(null);
    const rejected = onSubmit(text);
    if (rejected) {
      setError(rejected);
      return;
    }
    setText("");
    onClose();
  }

  async function pasteFromClipboard() {
    try {
      const value = await navigator.clipboard.readText();
      setText(value.slice(0, MAX_QR_PAYLOAD));
      setError(value.length > MAX_QR_PAYLOAD ? `Текст обрезан до ${MAX_QR_PAYLOAD} символов` : null);
    } catch {
      setError("Не удалось прочитать буфер обмена. Вставьте ссылку вручную.");
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // tap on the backdrop
      }}
      className="fixed inset-x-0 top-auto bottom-0 m-0 mx-auto w-full max-w-[480px] rounded-t-[28px] bg-surface p-0 text-fg shadow-card backdrop:bg-black/55 backdrop:backdrop-blur-[2px]"
    >
      <form
        onSubmit={submit}
        className="px-5 pt-3"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 20px)" }}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line-strong" aria-hidden="true" />
        <div className="flex items-center gap-2">
          <h2 id={`${id}-t`} className="flex-1 text-lg font-semibold tracking-tight">
            Ссылка из QR-кода
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <CloseIcon size={22} />
          </button>
        </div>
        <p id={`${id}-d`} className="mt-1 text-sm text-muted">
          Скопируйте ссылку на странице кассы или в счёте — она начинается с https://qr.nspk…
        </p>
        <label htmlFor={`${id}-i`} className="sr-only">
          Ссылка из QR-кода
        </label>
        <textarea
          id={`${id}-i`}
          value={text}
          onChange={(e) => {
            setText(e.target.value.slice(0, MAX_QR_PAYLOAD));
            setError(null);
          }}
          maxLength={MAX_QR_PAYLOAD}
          rows={4}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="url"
          placeholder="https://qr.nspk.demo/AD…"
          aria-describedby={`${id}-d ${id}-c`}
          aria-invalid={!!error}
          className="mt-3 w-full resize-none rounded-2xl bg-surface-2 px-4 py-3 font-mono text-[14px] leading-snug break-all ring-1 ring-line outline-none placeholder:text-muted focus:ring-2 focus:ring-primary"
        />
        <div className="mt-1 flex min-h-6 items-start justify-between gap-3 text-[13px]">
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : (
            <span />
          )}
          <span id={`${id}-c`} className="num shrink-0 text-muted">
            {text.length}/{MAX_QR_PAYLOAD}
          </span>
        </div>
        <div className={`mt-3 grid gap-2 ${canReadClipboard ? "grid-cols-2" : "grid-cols-1"}`}>
          {canReadClipboard ? (
            <button type="button" onClick={pasteFromClipboard} className={btn.secondary}>
              Вставить
            </button>
          ) : null}
          <button type="submit" className={btn.primary} disabled={!text.trim()}>
            Продолжить
          </button>
        </div>
      </form>
    </dialog>
  );
}
