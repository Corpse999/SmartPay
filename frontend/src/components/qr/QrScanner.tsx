"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { AlertIcon, CameraIcon, CardsIcon, ChevronLeftIcon, EditIcon, ImageIcon, RefreshIcon } from "@/components/icons";
import { SbpBadge, Spinner } from "@/components/ui";
import { useIsClient, usePageVisible } from "@/lib/hooks";
import {
  CAMERA_PROBLEM_TEXT,
  cameraErrorProblem,
  cameraSupportProblem,
  decodeImageFile,
  decodeVideoFrame,
  getNativeQrDetector,
  loadJsQr,
  normalizePayload,
  stopStream,
  type CameraProblem,
} from "@/lib/qr";
import { PasteSheet } from "./PasteSheet";

/** ~6 fps: enough for a responsive scan without burning the battery. */
const SCAN_INTERVAL_MS = 160;

interface CameraState {
  attempt: number;
  status: "starting" | "live" | "error";
  problem?: CameraProblem;
}

/**
 * Full-screen viewfinder. Calls `onDetected` once with a normalized payload
 * (from the camera, a photo or a pasted link). Never navigates to scanned URLs.
 */
export function QrScanner({ onDetected }: { onDetected: (payload: string) => void }) {
  const isClient = useIsClient();
  const pageVisible = usePageVisible();
  const support = isClient ? cameraSupportProblem() : null;

  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraFileRef = useRef<HTMLInputElement>(null);
  const galleryFileRef = useRef<HTMLInputElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [cam, setCam] = useState<CameraState>({ attempt: 0, status: "starting" });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const settled = cam.attempt === attempt;
  const status: "starting" | "live" | "error" = support ? "error" : settled ? cam.status : "starting";
  const problem: CameraProblem | null = support ?? (settled && cam.status === "error" ? (cam.problem ?? "failed") : null);
  const problemText = problem ? CAMERA_PROBLEM_TEXT[problem] : null;
  const canRetry = problem === "denied" || problem === "busy" || problem === "failed" || problem === "not_found";

  /** Hands a valid payload to the parent; returns the rejection message otherwise. */
  function submitPayload(raw: string): string | null {
    const check = normalizePayload(raw);
    if (!check.ok) return check.message;
    setNotice(null);
    onDetected(check.payload);
    return null;
  }

  /** Camera/photo result: a rejection is shown as a notice on the viewfinder. */
  function acceptScanned(raw: string): boolean {
    const error = submitPayload(raw);
    if (error) setNotice(error);
    return !error;
  }

  const isPaused = useEffectEvent(() => sheetOpen || decoding);
  const onFrameResult = useEffectEvent((text: string) => acceptScanned(text));

  // Camera lifecycle: runs only while the page/tab is visible. The cleanup stops all tracks,
  // so the camera turns off on unmount, when the route is hidden and when the tab is hidden.
  useEffect(() => {
    if (!isClient || support || !pageVisible) return;
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const canvas = document.createElement("canvas");
    const myAttempt = attempt;

    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then(
      async (s) => {
        if (cancelled) {
          stopStream(s);
          return;
        }
        stream = s;
        video.srcObject = s;
        try {
          await video.play();
        } catch {
          // autoplay of a muted inline video may still reject on some browsers; frames keep coming
        }
        if (cancelled) return;
        setCam({ attempt: myAttempt, status: "live" });

        const native = await getNativeQrDetector();
        const jsQr = native ? null : await loadJsQr().catch(() => null);
        if (cancelled) return;
        if (!native && !jsQr) {
          setCam({ attempt: myAttempt, status: "error", problem: "failed" });
          return;
        }

        const tick = async () => {
          if (cancelled) return;
          let text: string | null = null;
          if (!isPaused()) {
            try {
              if (native) {
                if (video.readyState >= 2) {
                  const found = await native.detect(video);
                  text = found.find((b) => b.rawValue)?.rawValue ?? null;
                }
              } else if (jsQr) {
                text = decodeVideoFrame(jsQr, video, canvas);
              }
            } catch {
              // frame not ready / transient detector error — try the next frame
            }
          }
          if (cancelled) return;
          if (text && onFrameResult(text)) return; // done: parent switches phase, cleanup stops the camera
          timer = window.setTimeout(tick, text ? 1500 : SCAN_INTERVAL_MS);
        };
        void tick();
      },
      (err: unknown) => {
        if (!cancelled) setCam({ attempt: myAttempt, status: "error", problem: cameraErrorProblem(err) });
      },
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stopStream(stream);
      stream = null;
      video.srcObject = null;
      canvas.width = 0;
      canvas.height = 0;
      // Next start (tab visible again / retry) shows «Запускаем камеру…» until the stream is live.
      setCam({ attempt: myAttempt, status: "starting" });
    };
  }, [isClient, support, pageVisible, attempt]);

  /** «Снять фото» opens the camera app; «Из галереи» lets the user pick a saved image/screenshot. */
  function openPhoto(source: "camera" | "gallery") {
    setNotice(null);
    (source === "camera" ? cameraFileRef : galleryFileRef).current?.click();
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = ""; // allow picking the same file again
    if (!file) return;
    setDecoding(true);
    setNotice(null);
    try {
      const text = await decodeImageFile(file);
      if (!text) {
        setNotice("QR-код на фото не найден. Снимите ближе, ровно и без бликов.");
        return;
      }
      acceptScanned(text);
    } catch (err) {
      setNotice(err instanceof Error && err.message ? err.message : "Не удалось прочитать фото");
    } finally {
      setDecoding(false);
    }
  }

  const liveText = decoding
    ? "Распознаём QR-код на фото…"
    : status === "starting"
      ? "Запускаем камеру…"
      : status === "live"
        ? "Наведите камеру на QR-код"
        : (problemText?.title ?? "");

  return (
    <div className="fixed inset-0 z-30 mx-auto flex max-w-[480px] flex-col overflow-hidden bg-black text-white">
      <video
        ref={videoRef}
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
          status === "live" ? "opacity-100" : "opacity-0"
        }`}
        playsInline
        muted
        autoPlay
        aria-hidden="true"
      />

      <div
        className="relative flex min-h-0 flex-1 flex-col"
        style={{
          paddingTop: "calc(env(safe-area-inset-top) + 8px)",
          paddingBottom: "calc(env(safe-area-inset-bottom) + 84px)",
        }}
      >
        <header className="relative z-10 flex items-center gap-2 px-3">
          <Link
            href="/"
            aria-label="Закрыть сканер"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/35 backdrop-blur-md transition-colors hover:bg-black/50"
          >
            <ChevronLeftIcon />
          </Link>
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">Оплата по QR</h1>
          <SbpBadge className="bg-white/90 text-[#1d1b4b]" />
        </header>

        <div className="relative z-0 flex min-h-0 flex-1 items-center justify-center px-6 py-4">
          {problemText ? (
            <div
              role="alert"
              className="relative z-10 w-full max-w-[340px] rounded-surface bg-white/10 p-5 text-center ring-1 ring-white/15 backdrop-blur-xl"
            >
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/15">
                <CameraIcon size={24} />
              </span>
              <p className="mt-3 text-lg font-semibold">{problemText.title}</p>
              <p className="mt-1.5 text-sm text-white/80">{problemText.text}</p>
              <button
                type="button"
                onClick={() => openPhoto("camera")}
                disabled={decoding}
                className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white px-5 text-[15px] font-semibold text-[#0d1220] transition-transform active:scale-[0.98] disabled:opacity-60"
              >
                {decoding ? <Spinner /> : <CameraIcon size={20} />}
                {decoding ? "Распознаём…" : "Сфотографировать QR"}
              </button>
              <button
                type="button"
                onClick={() => openPhoto("gallery")}
                disabled={decoding}
                className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white/15 px-4 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
              >
                <ImageIcon size={18} />
                Выбрать из галереи
              </button>
              {canRetry && !support ? (
                <button
                  type="button"
                  onClick={() => setAttempt((a) => a + 1)}
                  className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white/90 hover:bg-white/10"
                >
                  <RefreshIcon size={18} />
                  Попробовать снова
                </button>
              ) : null}
            </div>
          ) : (
            <div
              className="relative aspect-square w-[min(72vw,280px)] rounded-[28px]"
              style={{ boxShadow: "0 0 0 100vmax rgba(0, 0, 0, 0.55)" }}
              aria-hidden="true"
            >
              <span className="absolute -top-0.5 -left-0.5 h-10 w-10 rounded-tl-[28px] border-t-4 border-l-4 border-white" />
              <span className="absolute -top-0.5 -right-0.5 h-10 w-10 rounded-tr-[28px] border-t-4 border-r-4 border-white" />
              <span className="absolute -bottom-0.5 -left-0.5 h-10 w-10 rounded-bl-[28px] border-b-4 border-l-4 border-white" />
              <span className="absolute -right-0.5 -bottom-0.5 h-10 w-10 rounded-br-[28px] border-r-4 border-b-4 border-white" />
              {status === "live" && !decoding ? (
                <span className="qr-scan-line absolute inset-x-5 h-0.5 rounded-full bg-[#7c74ff]" />
              ) : (
                <span className="absolute inset-0 flex items-center justify-center">
                  <Spinner size={28} className="text-white/80" />
                </span>
              )}
            </div>
          )}
        </div>

        <div className="relative z-10 px-4">
          <p className="text-center text-[15px] font-medium text-white/90" role="status" aria-live="polite">
            {liveText}
          </p>
          {status === "live" ? (
            <p className="mt-0.5 text-center text-[13px] text-white/60">Оплата по QR-коду СБП на кассе или в счёте</p>
          ) : null}
          {notice ? (
            <p
              role="alert"
              className="mx-auto mt-3 flex max-w-[360px] items-start gap-2 rounded-2xl bg-white/12 px-4 py-2.5 text-sm text-white ring-1 ring-white/15 backdrop-blur-md"
            >
              <AlertIcon size={18} className="mt-0.5 shrink-0 text-[#ffc56b]" />
              <span>{notice}</span>
            </p>
          ) : null}

          <div className="mt-5 grid grid-cols-4 gap-1">
            <ActionButton
              onClick={() => openPhoto("camera")}
              disabled={decoding}
              label="Снять фото"
              icon={decoding ? <Spinner size={22} /> : <CameraIcon size={24} />}
              highlight={!!problem}
            />
            <ActionButton
              onClick={() => openPhoto("gallery")}
              disabled={decoding}
              label="Из галереи"
              icon={<ImageIcon size={24} />}
            />
            <ActionButton
              onClick={() => {
                setNotice(null);
                setSheetOpen(true);
              }}
              label="Вставить ссылку"
              icon={<EditIcon size={22} />}
            />
            <Link
              href="/pay/manual"
              className="flex min-h-[76px] flex-col items-center justify-start gap-1.5 rounded-2xl px-0.5 pt-1 text-center text-[12px] leading-tight font-medium text-white/90"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 backdrop-blur-md">
                <CardsIcon size={22} />
              </span>
              Оплата без QR
            </Link>
          </div>
        </div>
      </div>

      {/* Hidden pickers: with `capture` the phone opens the camera app, without it — the gallery/files. */}
      <input
        ref={cameraFileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onFile}
      />
      <input
        ref={galleryFileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onFile}
      />

      <PasteSheet open={sheetOpen} onClose={() => setSheetOpen(false)} onSubmit={submitPayload} />
    </div>
  );
}

function ActionButton({
  onClick,
  label,
  icon,
  disabled,
  highlight,
}: {
  onClick: () => void;
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  highlight?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="group flex min-h-[76px] flex-col items-center justify-start gap-1.5 rounded-2xl px-0.5 pt-1 text-center text-[12px] leading-tight font-medium text-white/90 disabled:opacity-60"
    >
      <span
        className={`flex h-12 w-12 items-center justify-center rounded-full backdrop-blur-md transition-transform group-active:scale-95 ${
          highlight ? "bg-white text-[#0d1220]" : "bg-white/15"
        }`}
      >
        {icon}
      </span>
      {label}
    </button>
  );
}
