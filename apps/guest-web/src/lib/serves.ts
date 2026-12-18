/** "2", "3–4", or null when the venue hasn't said. Latin digits in every language. */
export function servesFigure(min?: number | null, max?: number | null): string | null {
  if (min == null) return null;
  return max != null && max !== min ? `${min}–${max}` : String(min);
}

/** The serves wording for figure n: Urdu needs the singular "فرد" for exactly one person. */
export function servesTemplate(dish: { serves: string; servesOne: string }, n: string): string {
  return n === "1" ? dish.servesOne : dish.serves;
}
