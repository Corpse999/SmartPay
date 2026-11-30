import { Archivo, Outfit, Unbounded } from "next/font/google";
import type { PaymentSystem } from "./types";

/*
 * Free stand-ins for the payment networks' own typefaces, which are proprietary and not licensable here
 * (Visa Dialect, Mark for MC; the Visa, Мир and UnionPay wordmarks are custom-drawn). Each is the closest
 * look-alike on Google Fonts, self-hosted by next/font. preload: false — they are only needed on the card form.
 */
const archivo = Archivo({ subsets: ["latin"], weight: ["700", "800"], style: ["italic"], display: "swap", preload: false });
const outfit = Outfit({ subsets: ["latin"], weight: ["500"], display: "swap", preload: false });
const unbounded = Unbounded({ subsets: ["cyrillic"], weight: ["700"], display: "swap", preload: false });

export const PAYMENT_SYSTEM_FONT_CLASS: Record<PaymentSystem, string> = {
  // Heavy italic capitals, like the VISA wordmark
  visa: `${archivo.className} font-extrabold italic uppercase tracking-[0.02em]`,
  // Geometric lowercase, like the "mastercard" wordmark (set in Mark for MC)
  mastercard: `${outfit.className} font-medium lowercase tracking-[-0.01em]`,
  // Wide bold capitals, like the МИР logo
  mir: `${unbounded.className} font-bold uppercase text-[13px]`,
  // Bold italic, like the UnionPay wordmark
  unionpay: `${archivo.className} font-bold italic tracking-[-0.01em]`,
};
