"use client";

/**
 * QR decoding helpers for the SBP payment flow.
 *
 * - Live camera: native `BarcodeDetector` when it supports "qr_code", otherwise `jsqr` on canvas frames.
 * - Photo: `jsqr` (lazy-loaded) on a downscaled copy of the image, normal and inverted.
 *
 * Decoded text is never navigated to or rendered as HTML: it is only sent to POST /api/qr/resolve.
 */

/** Same limit as the backend contract (`payload: 1..512`). */
export const MAX_QR_PAYLOAD = 512;
/** Longest side of a photo before decoding. */
const PHOTO_MAX_SIDE = 1280;
/** Longest side of a camera frame for the jsqr fallback. */
const FRAME_MAX_SIDE = 640;
/** Hard limit for selected files (decoding happens in memory). */
const MAX_PHOTO_BYTES = 30 * 1024 * 1024;

type JsQr = typeof import("jsqr").default;

let jsQrPromise: Promise<JsQr> | null = null;

/** Lazily loads jsqr (kept out of the main bundle). */
export function loadJsQr(): Promise<JsQr> {
  if (!jsQrPromise) {
    jsQrPromise = import("jsqr").then((mod) => {
      // CommonJS interop: module.exports is the function itself.
      const m = mod as unknown as { default: JsQr | { default: JsQr } };
      return typeof m.default === "function" ? m.default : m.default.default;
    });
    jsQrPromise.catch(() => {
      jsQrPromise = null; // allow retry after a chunk load failure
    });
  }
  return jsQrPromise;
}

/* ---------- Native BarcodeDetector (not in TS DOM lib yet) ---------- */

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource | ImageBitmap): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorCtor {
  new (options?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

let nativeDetectorPromise: Promise<BarcodeDetectorLike | null> | null = null;

/** Native QR detector if the browser supports one, else null. Never throws. */
export function getNativeQrDetector(): Promise<BarcodeDetectorLike | null> {
  if (!nativeDetectorPromise) {
    nativeDetectorPromise = (async () => {
      try {
        const Ctor = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
        if (!Ctor) return null;
        if (Ctor.getSupportedFormats) {
          const formats = await Ctor.getSupportedFormats();
          if (!formats.includes("qr_code")) return null;
        }
        return new Ctor({ formats: ["qr_code"] });
      } catch {
        return null;
      }
    })();
  }
  return nativeDetectorPromise;
}

/* ---------- Payload ---------- */

export type PayloadCheck = { ok: true; payload: string } | { ok: false; message: string };

/** Trims the text and enforces the contract limits. Does not validate the SBP format (the bank does). */
export function normalizePayload(raw: string): PayloadCheck {
  // Drop zero-width chars and surrounding whitespace that copy/paste tends to add.
  const payload = raw.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!payload) return { ok: false, message: "Вставьте ссылку из QR-кода" };
  if (payload.length > MAX_QR_PAYLOAD) {
    return { ok: false, message: `Слишком длинная ссылка: максимум ${MAX_QR_PAYLOAD} символов` };
  }
  return { ok: true, payload };
}

/* ---------- Canvas helpers ---------- */

function fitSize(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) };
}

function drawToImageData(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxSide: number,
): ImageData | null {
  const { w, h } = fitSize(srcW, srcH, maxSide);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Decodes one video frame with jsqr. Returns the text or null. */
export function decodeVideoFrame(jsQr: JsQr, video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const data = drawToImageData(canvas, video, video.videoWidth, video.videoHeight, FRAME_MAX_SIDE);
  if (!data) return null;
  const code = jsQr(data.data, data.width, data.height, { inversionAttempts: "dontInvert" });
  return code?.data ? code.data : null;
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Не удалось открыть изображение. Попробуйте другое фото."));
    };
    img.src = url;
  });
}

/**
 * Finds a QR code on a photo. Resolves with the decoded text, or null if no QR was found.
 * Rejects with a user-facing Error if the file cannot be read.
 */
export async function decodeImageFile(file: File): Promise<string | null> {
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error("Выберите изображение с QR-кодом");
  }
  if (file.size > MAX_PHOTO_BYTES) {
    throw new Error("Файл слишком большой. Выберите фото до 30 МБ.");
  }

  const img = await loadImage(file);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  if (!srcW || !srcH) throw new Error("Не удалось открыть изображение. Попробуйте другое фото.");

  const canvas = document.createElement("canvas");
  try {
    const native = await getNativeQrDetector();
    if (native) {
      try {
        const found = await native.detect(img);
        const hit = found.find((b) => b.rawValue);
        if (hit) return hit.rawValue;
      } catch {
        // fall through to jsqr
      }
    }

    const jsQr = await loadJsQr();
    // Full resolution (≤1280) first, then a smaller copy: noisy photos often decode better downscaled.
    for (const side of [PHOTO_MAX_SIDE, 720]) {
      if (side !== PHOTO_MAX_SIDE && Math.max(srcW, srcH) <= side) continue;
      const data = drawToImageData(canvas, img, srcW, srcH, side);
      if (!data) throw new Error("Браузер не смог обработать изображение");
      const code = jsQr(data.data, data.width, data.height, { inversionAttempts: "attemptBoth" });
      if (code?.data) return code.data;
    }
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/* ---------- Camera ---------- */

export type CameraProblem = "insecure" | "unsupported" | "denied" | "not_found" | "busy" | "failed";

/** Why the camera cannot even be requested in this browser/context, or null if it can. */
export function cameraSupportProblem(): CameraProblem | null {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext) return "insecure";
  if (!navigator.mediaDevices?.getUserMedia) return "unsupported";
  return null;
}

/** Maps a getUserMedia rejection to a problem kind. */
export function cameraErrorProblem(err: unknown): CameraProblem {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "not_found";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "busy";
    default:
      return "failed";
  }
}

export const CAMERA_PROBLEM_TEXT: Record<CameraProblem, { title: string; text: string }> = {
  insecure: {
    title: "Камера недоступна по HTTP",
    text: "Браузер даёт доступ к камере только на сайтах с https:// или на localhost. Сфотографируйте QR-код кнопкой «Снять фото», выберите снимок «Из галереи» или вставьте ссылку.",
  },
  unsupported: {
    title: "Браузер не поддерживает камеру",
    text: "Сфотографируйте QR-код кнопкой «Снять фото», выберите снимок «Из галереи» или вставьте ссылку из QR.",
  },
  denied: {
    title: "Нет доступа к камере",
    text: "Разрешите доступ к камере в настройках браузера и нажмите «Попробовать снова» — или сфотографируйте QR-код.",
  },
  not_found: {
    title: "Камера не найдена",
    text: "На устройстве нет доступной камеры. Выберите фото QR-кода или вставьте ссылку.",
  },
  busy: {
    title: "Камера занята",
    text: "Камеру использует другое приложение. Закройте его и попробуйте снова — или сфотографируйте QR-код.",
  },
  failed: {
    title: "Не удалось запустить камеру",
    text: "Попробуйте снова или воспользуйтесь кнопками «Снять фото» или «Из галереи».",
  },
};

/** Stops every track of the stream (turns the camera indicator off). */
export function stopStream(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((t) => t.stop());
}
