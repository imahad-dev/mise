import localFont from "next/font/local";

/** Urdu and Arabic text (Naskh: a third of Nastaliq's size, no clipping; research urdu_ui.md).
 *  Not preloaded, and limited to Arabic code points, so English pages never download it. */
export const naskh = localFont({
  src: [
    { path: "../../node_modules/@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-700-normal.woff2", weight: "700" },
  ],
  declarations: [
    { prop: "unicode-range", value: "U+0600-06FF, U+0750-077F, U+0870-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FEFC" },
  ],
  display: "swap",
  // No Arial stand-in: it would take the Latin letters that belong to the venue's own font.
  adjustFontFallback: false,
  preload: false,
  variable: "--font-naskh",
});
