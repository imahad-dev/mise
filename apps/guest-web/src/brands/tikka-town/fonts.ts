import localFont from "next/font/local";

// Bold condensed shop-sign display and a sturdy grotesque text face. Free (OFL).
export const display = localFont({ src: "../../../node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2", variable: "--brand-display-face", weight: "400", display: "swap" });
export const text = localFont({ src: "../../../node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2", weight: "100 900", variable: "--brand-text-face", display: "swap" });
