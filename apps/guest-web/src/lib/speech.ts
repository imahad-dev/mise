/** Browser speech for the waiter: the phone recognises and speaks; audio never reaches us. */

const SPEECH_LANG: Record<string, string> = { en: "en-GB", ur: "ur-PK", ar: "ar-AE" };

export function speechLang(locale: string): string {
  return SPEECH_LANG[locale] ?? "en-GB";
}

type Results = ArrayLike<ArrayLike<{ transcript: string }>>;

export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: Results }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export type RecognitionCtor = new () => RecognitionLike;

export function recognitionCtor(
  w: Window | undefined = typeof window === "undefined" ? undefined : window,
): RecognitionCtor | null {
  if (!w) return null;
  const x = w as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return x.SpeechRecognition ?? x.webkitSpeechRecognition ?? null;
}

export function transcriptOf(results: Results): string {
  return Array.from(results, (r) => r[0]?.transcript ?? "").join("");
}

/** Names browsers give their human-sounding voices: Edge "Online (Natural)", Chrome "Google …", Apple "Enhanced"/"Premium". */
const NATURAL = /natural|neural|online|premium|enhanced|google/i;

/**
 * Same language only, else none. Within it a natural voice beats a robotic one, even from
 * another region, then the exact region wins (some phones write en_GB).
 */
export function pickVoice<V extends { lang: string; name?: string; localService?: boolean }>(
  voices: readonly V[],
  tag: string,
): V | null {
  const norm = (l: string) => l.toLowerCase().replace("_", "-");
  const want = norm(tag);
  const base = want.split("-")[0];
  const score = (v: V) =>
    (NATURAL.test(v.name ?? "") || v.localService === false ? 2 : 0) + (norm(v.lang) === want ? 1 : 0);
  let best: V | null = null;
  for (const v of voices) {
    if (norm(v.lang).split("-")[0] !== base) continue;
    if (!best || score(v) > score(best)) best = v;
  }
  return best;
}

const KEY = "waiter-voice";
const local = () => (typeof window === "undefined" ? null : window.localStorage);

export function readSpeakOn(storage: () => Storage | null = local): boolean {
  try {
    return storage()?.getItem(KEY) !== "off";
  } catch {
    return true; // storage blocked (private mode): speak by default
  }
}

export function writeSpeakOn(on: boolean, storage: () => Storage | null = local): void {
  try {
    storage()?.setItem(KEY, on ? "on" : "off");
  } catch {
    // storage blocked: the choice lasts until the page closes
  }
}
