import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import { Suspense } from "react";
import { TabBar, TabBarFallback } from "@/components/TabBar";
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
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icon.svg" }],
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
      </head>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-surface focus:px-4 focus:py-2 focus:shadow-soft"
        >
          Перейти к содержимому
        </a>
        {/* Opaque strip under the iOS status bar. With viewport-fit=cover, scrolled content would otherwise
            pass under it and iOS Safari renders that edge blurred; a fixed solid element covers the area
            and also gives Safari a colour to tint its top bar with. */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-40 bg-bg"
          style={{ height: "env(safe-area-inset-top)" }}
        />
        <main
          id="main"
          className="mx-auto w-full max-w-[480px] px-4"
          style={{
            paddingTop: "calc(env(safe-area-inset-top) + 12px)",
            paddingBottom: "calc(env(safe-area-inset-bottom) + 104px)",
          }}
        >
          {children}
        </main>
        <Suspense fallback={<TabBarFallback />}>
          <TabBar />
        </Suspense>
      </body>
    </html>
  );
}
