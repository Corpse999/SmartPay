export const INTRO_STORAGE_KEY = "smartpay-intro-played";

/**
 * Delay after the overlay's own animation ends (2.6s) before dropping the class: the content stagger runs until
 * ~3.0s (see "Launch intro" in globals.css), plus margin.
 */
const INTRO_TAIL_MS = 700;
/** Safety net in case `animationend` never arrives (e.g. the page was hidden while loading). */
const INTRO_MAX_MS = 6000;

/**
 * Inline <head> script for the launch intro (see "Launch intro" in globals.css).
 *
 * Runs once per document load — i.e. once per app launch in the standalone PWA; client-side navigations
 * never re-run it. sessionStorage additionally skips the intro on reloads within the same session.
 * Adds `intro` to <html> before first paint (so there is no flash of un-animated content) and removes it
 * once the intro is over, which hides the overlay (display: none) and drops the entrance animations, so they
 * don't replay when a kept-alive route becomes visible again. Skipped entirely under prefers-reduced-motion.
 * Without JS the class is never added and the app renders as usual.
 */
export const INTRO_INIT_SCRIPT = `(function(){try{var d=document.documentElement,k=${JSON.stringify(
  INTRO_STORAGE_KEY,
)};if(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;try{if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,"1")}catch(e){}d.classList.add("intro");var done=false;function end(){if(done)return;done=true;d.classList.remove("intro");document.removeEventListener("animationend",onEnd)}function onEnd(e){if(e.animationName==="intro-overlay")setTimeout(end,${INTRO_TAIL_MS})}document.addEventListener("animationend",onEnd);setTimeout(end,${INTRO_MAX_MS})}catch(e){}})();`;
