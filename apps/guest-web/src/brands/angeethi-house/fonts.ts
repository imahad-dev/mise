import localFont from "next/font/local";

// Heavy condensed display (coal-grill signboard) and a plain working text face. Free (OFL).
export const display = localFont({ src: "../../../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2", variable: "--brand-display-face", weight: "400", display: "swap" });
export const text = localFont({ src: "../../../node_modules/@fontsource-variable/work-sans/files/work-sans-latin-wght-normal.woff2", weight: "100 900", variable: "--brand-text-face", display: "swap" });
