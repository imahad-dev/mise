import localFont from "next/font/local";

// Light geometric display (calm tea room) and a soft text face. Free (OFL).
export const display = localFont({ src: [
    { path: "../../../node_modules/@fontsource/jost/files/jost-latin-300-normal.woff2", weight: "300" },
    { path: "../../../node_modules/@fontsource/jost/files/jost-latin-400-normal.woff2", weight: "400" },
  ], variable: "--brand-display-face", display: "swap" });
export const text = localFont({ src: "../../../node_modules/@fontsource-variable/karla/files/karla-latin-wght-normal.woff2", weight: "200 800", variable: "--brand-text-face", display: "swap" });
