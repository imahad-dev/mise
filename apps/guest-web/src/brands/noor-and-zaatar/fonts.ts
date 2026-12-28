import localFont from "next/font/local";

// Display with Latin and Arabic glyphs (logo band and Arabic headings share it) and a clean text face. Free (OFL).
const messiriArabic = localFont({
  src: "../../../node_modules/@fontsource/el-messiri/files/el-messiri-arabic-600-normal.woff2",
  weight: "600",
  variable: "--messiri-arabic",
  display: "swap",
  // No fallback of its own: it would catch Latin letters before the Latin file.
  adjustFontFallback: false,
  declarations: [
    { prop: "unicode-range", value: "U+0600-06FF, U+0750-077F, U+0870-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FEFC" },
  ],
});
const messiriLatin = localFont({
  src: "../../../node_modules/@fontsource/el-messiri/files/el-messiri-latin-600-normal.woff2",
  weight: "600",
  variable: "--messiri-latin",
  display: "swap",
});
export const display = {
  variable: `${messiriArabic.variable} ${messiriLatin.variable} [--brand-display-face:var(--messiri-arabic),var(--messiri-latin)]`,
};
export const text = localFont({ src: "../../../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2", weight: "300 900", variable: "--brand-text-face", display: "swap" });
