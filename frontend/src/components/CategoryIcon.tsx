import {
  Car,
  Clapperboard,
  Coffee,
  CreditCard,
  Fuel,
  Laptop,
  Lightbulb,
  type LucideIcon,
  Package,
  Pill,
  Plane,
  Scissors,
  Shirt,
  ShoppingCart,
  TramFront,
  UtensilsCrossed,
} from "lucide-react";

/** Icon and tint per category id (ids are fixed by the API contract; unknown ids fall back to a card). */
const CATEGORY_VISUALS: Record<string, { icon: LucideIcon; tint: string }> = {
  groceries: { icon: ShoppingCart, tint: "#16a34a" },
  restaurants: { icon: UtensilsCrossed, tint: "#ea580c" },
  cafe: { icon: Coffee, tint: "#b45309" },
  taxi: { icon: Car, tint: "#ca8a04" },
  transport: { icon: TramFront, tint: "#0284c7" },
  fuel: { icon: Fuel, tint: "#dc2626" },
  pharmacy: { icon: Pill, tint: "#0d9488" },
  clothing: { icon: Shirt, tint: "#9333ea" },
  electronics: { icon: Laptop, tint: "#4f46e5" },
  marketplace: { icon: Package, tint: "#c026d3" },
  travel: { icon: Plane, tint: "#2563eb" },
  entertainment: { icon: Clapperboard, tint: "#e11d48" },
  beauty: { icon: Scissors, tint: "#db2777" },
  utilities: { icon: Lightbulb, tint: "#d97706" },
  other: { icon: CreditCard, tint: "#64748b" },
};
const FALLBACK = CATEGORY_VISUALS.other;

const TILE_SIZES = {
  xs: { box: "h-6 w-6 rounded-lg", icon: 14 },
  sm: { box: "h-9 w-9 rounded-xl", icon: 18 },
  md: { box: "h-11 w-11 rounded-[14px]", icon: 21 },
  lg: { box: "h-14 w-14 rounded-2xl", icon: 26 },
} as const;

/** Bare category glyph in the current text colour. Decorative. */
export function CategoryGlyph({ id, size = 16, className = "" }: { id: string; size?: number; className?: string }) {
  const Icon = (CATEGORY_VISUALS[id] ?? FALLBACK).icon;
  return <Icon size={size} strokeWidth={2} className={className} aria-hidden="true" focusable="false" />;
}

/** Leading icon tile for list rows: category glyph on a soft tint of its colour. Decorative. */
export function CategoryIcon({
  id,
  size = "md",
  className = "",
}: {
  id: string;
  size?: keyof typeof TILE_SIZES;
  className?: string;
}) {
  const { icon: Icon, tint } = CATEGORY_VISUALS[id] ?? FALLBACK;
  const s = TILE_SIZES[size];
  return (
    <span
      aria-hidden="true"
      style={{ "--tint": tint } as React.CSSProperties}
      className={`inline-flex shrink-0 items-center justify-center bg-[color-mix(in_srgb,var(--tint)_13%,transparent)] text-(--tint) dark:bg-[color-mix(in_srgb,var(--tint)_22%,transparent)] dark:text-[color-mix(in_srgb,var(--tint)_55%,white)] ${s.box} ${className}`}
    >
      <Icon size={s.icon} strokeWidth={2} focusable="false" />
    </span>
  );
}
