"use client";

import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { isAbortError } from "./api";
import { getThemeSnapshot, subscribeTheme, type ThemePref } from "./theme";

interface ApiState<T> {
  req: string | null;
  base: string | null;
  data: T | undefined;
  error: unknown;
}

export interface ApiResource<T> {
  /** Last successful data for this key (kept while refreshing). */
  data: T | undefined;
  /** Error of the latest settled request, if it failed. */
  error: unknown;
  /** True while the current request is in flight. */
  loading: boolean;
  reload: () => void;
}

/**
 * Minimal data-fetching hook. `key` identifies the request (null = skip);
 * changing it re-fetches and aborts the stale request.
 */
export function useApi<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  options: { keepPrevious?: boolean } = {},
): ApiResource<T> {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<ApiState<T>>({ req: null, base: null, data: undefined, error: null });
  const req = key === null ? null : `${key}#${nonce}`;
  const run = useEffectEvent((signal: AbortSignal) => fetcher(signal));

  useEffect(() => {
    if (key === null || req === null) return;
    const ctrl = new AbortController();
    run(ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) setState({ req, base: key, data, error: null });
      },
      (error: unknown) => {
        if (ctrl.signal.aborted || isAbortError(error)) return;
        setState((prev) => ({ ...prev, req, error }));
      },
    );
    return () => ctrl.abort();
  }, [key, req]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const settled = req !== null && state.req === req;

  return {
    data: options.keepPrevious || state.base === key ? state.data : undefined,
    error: settled ? state.error : null,
    loading: req !== null && !settled,
    reload,
  };
}

const noopSubscribe = () => () => {};

/** False during SSR/hydration, true afterwards — without setState in effects. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

export function useThemePref(): ThemePref | null {
  return useSyncExternalStore(subscribeTheme, getThemeSnapshot, () => null);
}

/** Returns `value` after it stops changing for `delay` ms. */
export function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

const minuteNow = () => Math.floor(Date.now() / 60_000) * 60_000;
const subscribeMinute = (cb: () => void) => {
  const t = window.setInterval(cb, 30_000);
  return () => window.clearInterval(t);
};

/** Current time (minute precision) on the client, null during SSR. */
export function useNow(): number | null {
  return useSyncExternalStore(
    subscribeMinute,
    minuteNow,
    () => null,
  );
}

const secondNow = () => Math.floor(Date.now() / 1000) * 1000;
const subscribeSecond = (cb: () => void) => {
  const t = window.setInterval(cb, 1000);
  return () => window.clearInterval(t);
};

/** Current time (second precision, ticks every second) on the client, null during SSR. For countdowns. */
export function useSecondNow(): number | null {
  return useSyncExternalStore(subscribeSecond, secondNow, () => null);
}

const subscribeVisibility =(cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};

/** True while the browser tab is visible (false during SSR). */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
    () => false,
  );
}
