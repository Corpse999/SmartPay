export type ThemePref = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "cashbackpilot-theme";
export const THEME_COLORS = { light: "#f3f4f7", dark: "#0a0b0f" } as const;

/**
 * Inline <head> script: applies the saved theme before first paint and keeps
 * following the OS setting while the preference is "system".
 * Logic must stay in sync with `applyTheme` below.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement,k=${JSON.stringify(
  THEME_STORAGE_KEY,
)},m=window.matchMedia("(prefers-color-scheme: dark)");function r(){var p=null;try{p=localStorage.getItem(k)}catch(e){}return p==="light"||p==="dark"?p:"system"}function a(){var p=r(),dk=p==="dark"||(p==="system"&&m.matches);d.classList.toggle("dark",dk);d.setAttribute("data-theme",dk?"dark":"light");d.style.colorScheme=dk?"dark":"light";var t=document.querySelector('meta[name="theme-color"]');if(t)t.setAttribute("content",dk?${JSON.stringify(
  THEME_COLORS.dark,
)}:${JSON.stringify(THEME_COLORS.light)})}a();if(m.addEventListener)m.addEventListener("change",a)}catch(e){}})();`;

function isPref(v: unknown): v is ThemePref {
  return v === "system" || v === "light" || v === "dark";
}

/** Saved preference, or null when storage is unavailable. */
function readStoredPref(): ThemePref | null {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPref(v) ? v : "system";
  } catch {
    return null;
  }
}

export function readThemePref(): ThemePref {
  return readStoredPref() ?? sessionPref ?? "system";
}

export function applyTheme(pref: ThemePref): void {
  const root = document.documentElement;
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const dark = pref === "dark" || (pref === "system" && systemDark);
  root.classList.toggle("dark", dark);
  root.setAttribute("data-theme", dark ? "dark" : "light");
  root.style.colorScheme = dark ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? THEME_COLORS.dark : THEME_COLORS.light);
}

const listeners = new Set<() => void>();
// In-memory fallback for when localStorage is not usable.
let sessionPref: ThemePref | null = null;

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // storage unavailable (private mode etc.) — still apply for this session
  }
  sessionPref = pref;
  applyTheme(pref);
  listeners.forEach((l) => l());
}

export function getThemeSnapshot(): ThemePref {
  return readThemePref();
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) {
      applyTheme(readThemePref());
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
