import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import { Suspense } from "react";
import { BrandMark } from "@/components/BrandMark";
import { RouteAnimator } from "@/components/RouteAnimator";
import { TabBar, TabBarFallback } from "@/components/TabBar";
import { INTRO_INIT_SCRIPT } from "@/lib/intro";
import { THEME_COLORS, THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin", "cyrillic"],
  display: "swap",
  variable: "--font-manrope",
});

export const metadata: Metadata = {
  title: {
    default: "SmartPay",
    template: "%s · SmartPay",
  },
  description: "Демо: выбирает карту с максимальным кэшбэком для каждой покупки.",
  applicationName: "SmartPay",
  appleWebApp: {
    capable: true,
    title: "SmartPay",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/brand/apple-touch-icon-180.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={manrope.variable} suppressHydrationWarning>
      <head>
        <meta name="theme-color" content={THEME_COLORS.light} />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INTRO_INIT_SCRIPT }} />
      </head>
      <body>
        {/* Launch intro: rendered only while <html> has the `intro` class (set by INTRO_INIT_SCRIPT), fades out
            by itself in pure CSS and is display:none afterwards — so it never stays as a fixed top element. */}
        <div className="intro-overlay" aria-hidden="true">
          <span className="intro-halo" />
          <div className="intro-brand">
            <div className="intro-lockup">
              <span className="intro-mark">
                <BrandMark className="intro-mark-glyph" />
              </span>
              <span className="intro-word" data-text="SmartPay">
                Smart<span className="intro-word-accent">Pay</span>
              </span>
            </div>
            <p className="intro-tagline">
              <span>Больше выгоды.</span>
              <span>Меньше усилий.</span>
            </p>
          </div>
        </div>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-surface focus:px-4 focus:py-2 focus:shadow-soft"
        >
          Перейти к содержимому
        </a>
        {/* Deliberately no fixed element at the top edge: on iOS 26 a fixed top element makes WebKit build its
            own scroll-edge blur/tint ("plate") from it. The status bar (statusBarStyle "black-translucent")
            is drawn over the plain page background; <main> padding keeps content clear of it. */}
        <main
          id="main"
          className="mx-auto w-full max-w-[480px] px-4"
          style={{
            paddingTop: "calc(env(safe-area-inset-top) + var(--top-gap))",
            paddingBottom: "calc(env(safe-area-inset-bottom) + var(--tabbar-h) + 38px)",
          }}
        >
          {children}
        </main>
        {/* Stable wrapper: survives the Suspense fallback -> TabBar swap, so the intro slide-in isn't restarted. */}
        <div className="intro-tabbar">
          <Suspense fallback={<TabBarFallback />}>
            <TabBar />
          </Suspense>
        </div>
        <Suspense fallback={null}>
          <RouteAnimator />
        </Suspense>
      </body>
    </html>
  );
}
