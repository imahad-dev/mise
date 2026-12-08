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

/** Exact language-region first (some phones write en_GB), then the same language, else none. */
export function pickVoice<V extends { lang: string }>(voices: readonly V[], tag: string): V | null {
  const norm = (l: string) => l.toLowerCase().replace("_", "-");
  const want = norm(tag);
  const base = want.split("-")[0];
  return (
    voices.find((v) => norm(v.lang) === want) ??
    voices.find((v) => norm(v.lang).split("-")[0] === base) ??
    null
  );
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
