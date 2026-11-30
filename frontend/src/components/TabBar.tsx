"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import { CardsIcon, HistoryIcon, HomeIcon, PayIcon, SettingsIcon, type IconProps } from "./icons";

const TABS: { href: string; label: string; icon: ComponentType<IconProps>; primary?: boolean }[] = [
  { href: "/", label: "Главная", icon: HomeIcon },
  { href: "/cards", label: "Карты", icon: CardsIcon },
  { href: "/pay", label: "Оплата", icon: PayIcon, primary: true },
  { href: "/history", label: "История", icon: HistoryIcon },
  { href: "/settings", label: "Настройки", icon: SettingsIcon },
];

function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function TabBarView({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Основная навигация"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/80 shadow-bar backdrop-blur-xl backdrop-saturate-150 dark:bg-[#111215]/80"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul
        className="mx-auto flex max-w-[480px] items-start justify-between px-1.5 pt-1"
        style={{ height: "var(--tabbar-h)" }}
      >
        {TABS.map(({ href, label, icon: Icon, primary }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href} className="flex flex-1 justify-center">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`group flex h-[45px] min-w-14 flex-col items-center justify-start gap-[2px] rounded-2xl px-1 text-[11px] leading-[13px] font-semibold tracking-[0.01em] transition-colors ${
                  active ? "text-fg" : "text-muted hover:text-fg"
                }`}
              >
                {primary ? (
                  <span
                    className={`flex h-[30px] w-[52px] items-center justify-center rounded-full bg-primary text-primary-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_6px_14px_-6px_var(--primary)] transition-transform group-active:scale-95 ${
                      active ? "ring-2 ring-primary/30 ring-offset-2 ring-offset-surface" : ""
                    }`}
                  >
                    <Icon size={20} strokeWidth={2.2} />
                  </span>
                ) : (
                  <span
                    className={`flex h-[30px] w-14 items-center justify-center rounded-full transition-colors ${
                      active ? "bg-accent-soft text-accent" : ""
                    }`}
                  >
                    <Icon size={22} strokeWidth={active ? 2.2 : 1.8} />
                  </span>
                )}
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function TabBar() {
  return <TabBarView pathname={usePathname()} />;
}

/** Fallback while the pathname is unknown during prerendering. */
export function TabBarFallback() {
  return <TabBarView pathname={null} />;
}
