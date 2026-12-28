import localFont from "next/font/local";

// Display faces of the venue brands, for the printed QR cards and sample bill only.
const anton = localFont({ src: "../../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2", weight: "400", display: "swap" });
const jost = localFont({
  src: [
    { path: "../../node_modules/@fontsource/jost/files/jost-latin-300-normal.woff2", weight: "300" },
    { path: "../../node_modules/@fontsource/jost/files/jost-latin-400-normal.woff2", weight: "400" },
  ],
  display: "swap",
});
const bebas = localFont({ src: "../../node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2", weight: "400", display: "swap" });
const messiriArabic = localFont({
  src: "../../node_modules/@fontsource/el-messiri/files/el-messiri-arabic-600-normal.woff2",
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
  src: "../../node_modules/@fontsource/el-messiri/files/el-messiri-latin-600-normal.woff2",
  weight: "600",
  variable: "--messiri-latin",
  display: "swap",
});

export const VENUE_DISPLAY_CLASS: Record<string, string> = {
  "angeethi-house": anton.className,
  "kehwa-and-crumb": jost.className,
  "noor-and-zaatar": `${messiriArabic.variable} ${messiriLatin.variable} [font-family:var(--messiri-arabic),var(--messiri-latin)]`,
  "tikka-town": bebas.className,
};
