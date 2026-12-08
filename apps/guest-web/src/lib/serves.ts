/** "2", "3–4", or null when the venue hasn't said. Latin digits in every language. */
export function servesFigure(min?: number | null, max?: number | null): string | null {
  if (min == null) return null;
  return max != null && max !== min ? `${min}–${max}` : String(min);
}
