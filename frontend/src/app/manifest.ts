import type { MetadataRoute } from "next";
import { THEME_COLORS } from "@/lib/theme";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SmartPay",
    short_name: "SmartPay",
    description: "Демо: выбирает карту с максимальным кэшбэком для каждой покупки.",
    lang: "ru",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: THEME_COLORS.light,
    theme_color: THEME_COLORS.light,
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/brand/smartpay-icon-square-1024.png", sizes: "1024x1024", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
      { src: "/brand/smartpay-icon-fullbleed-1024.png", sizes: "1024x1024", type: "image/png", purpose: "maskable" },
    ],
  };
}
