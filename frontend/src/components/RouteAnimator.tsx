"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

const KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: "translateY(14px)" },
  { opacity: 1, transform: "none" },
];
const TIMING: KeyframeAnimationOptions = { duration: 380, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

/**
 * Plays the page enter animation on every navigation.
 *
 * A CSS animation alone isn't reliable here: with Cache Components a visited route is kept in a hidden <Activity>
 * and only re-shown, which doesn't restart CSS animations consistently in WebKit. So on each pathname change we
 * run it explicitly (Web Animations API) on the visible page wrapper (`.page-enter`, see PageTransition.tsx).
 * Only the page is animated, never the fixed tab bar. No fill, so no transform lingers after it ends.
 * View Transitions are deliberately not used: on iOS Safari they blanked the tab bar.
 */
export function RouteAnimator() {
  const pathname = usePathname();
  const first = useRef(true);

  useLayoutEffect(() => {
    // The first render is covered by the launch intro / the page's own fade-up.
    if (first.current) {
      first.current = false;
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const pages = document.querySelectorAll<HTMLElement>("#main .page-enter");
    for (const page of pages) {
      // Hidden (Activity) routes are display:none and have no client rects.
      if (page.getClientRects().length === 0) continue;
      page.getAnimations().forEach((a) => a.cancel());
      page.animate(KEYFRAMES, TIMING);
    }
  }, [pathname]);

  return null;
}
