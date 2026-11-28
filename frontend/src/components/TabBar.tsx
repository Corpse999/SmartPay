"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, SVGProps } from "react";
import { CardsIcon, HistoryIcon, HomeIcon, PayIcon, SettingsIcon } from "./icons";

type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

const TABS: { href: string; label: string; icon: Icon; primary?: boolean }[] = [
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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/85 shadow-bar backdrop-blur-xl backdrop-saturate-150"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto flex max-w-[480px] items-stretch justify-between px-2 pt-1.5 pb-1.5">
        {TABS.map(({ href, label, icon: Icon, primary }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href} className="flex flex-1 justify-center">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`group flex min-h-12 min-w-14 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 text-[11px] font-semibold transition-colors ${
                  active ? "text-accent" : "text-muted hover:text-fg"
                }`}
              >
                {primary ? (
                  <span
                    className={`flex h-9 w-12 items-center justify-center rounded-[14px] transition-transform group-active:scale-95 ${
                      active ? "bg-primary text-primary-fg shadow-soft" : "bg-accent-soft text-accent"
                    }`}
                  >
                    <Icon size={20} />
                  </span>
                ) : (
                  <span className="flex h-9 items-center justify-center">
                    <Icon size={23} strokeWidth={active ? 2.2 : 1.8} />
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
