import { describe, expect, it } from "vitest";
import { pickVoice, readSpeakOn, recognitionCtor, speechLang, transcriptOf, writeSpeakOn } from "./speech";

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  } as unknown as Storage;
};
const blocked = (): Storage => {
  throw new Error("storage blocked");
};

describe("speech", () => {
  it("listens in the page language", () => {
    expect(speechLang("en")).toBe("en-GB");
    expect(speechLang("ur")).toBe("ur-PK");
    expect(speechLang("ar")).toBe("ar-AE");
    expect(speechLang("fr")).toBe("en-GB");
  });

  it("finds a recogniser, prefixed or not, or none", () => {
    class R {}
    expect(recognitionCtor({ SpeechRecognition: R } as unknown as Window)).toBe(R);
    expect(recognitionCtor({ webkitSpeechRecognition: R } as unknown as Window)).toBe(R);
    expect(recognitionCtor({} as Window)).toBeNull();
  });

  it("picks the exact voice, then the language, else none", () => {
    const voices = [
      { lang: "en-US", name: "US" },
      { lang: "ar-SA", name: "Saudi" },
      { lang: "en_GB", name: "UK" },
    ];
    expect(pickVoice(voices, "en-GB")?.name).toBe("UK");
    expect(pickVoice(voices, "ar-AE")?.name).toBe("Saudi");
    expect(pickVoice(voices, "ur-PK")).toBeNull();
    expect(pickVoice([], "en-GB")).toBeNull();
  });

  it("prefers a natural-sounding voice, even from another region of the language", () => {
    const voices = [
      { lang: "ur-PK", name: "Microsoft Urdu Desktop" },
      { lang: "ur-PK", name: "Microsoft Uzma Online (Natural) - Urdu (Pakistan)" },
      { lang: "ar-AE", name: "Microsoft Hoda" },
      { lang: "ar-SA", name: "Microsoft Hamed Online (Natural) - Arabic (Saudi Arabia)" },
      { lang: "en-GB", name: "Daniel" },
      { lang: "en-GB", name: "Daniel (Enhanced)" },
      { lang: "en-US", name: "Google US English" },
      { lang: "fr-FR", name: "Amélie (Premium)" },
    ];
    expect(pickVoice(voices, "ur-PK")?.name).toContain("Uzma");
    expect(pickVoice(voices, "ar-AE")?.name).toContain("Hamed");
    expect(pickVoice(voices, "en-GB")?.name).toBe("Daniel (Enhanced)");
    // a natural voice in another language never wins
    expect(pickVoice([{ lang: "fr-FR", name: "Amélie (Premium)" }], "en-GB")).toBeNull();
  });

  it("counts a network voice as natural", () => {
    const voices = [
      { lang: "en-GB", name: "Local", localService: true },
      { lang: "en-GB", name: "Network", localService: false },
    ];
    expect(pickVoice(voices, "en-GB")?.name).toBe("Network");
  });

  it("joins the recognised words", () => {
    const results = [
      Object.assign([{ transcript: "what's your " }], { isFinal: true }),
      Object.assign([{ transcript: "best dish" }], { isFinal: false }),
    ];
    expect(transcriptOf(results)).toBe("what's your best dish");
  });

  it("keeps the speaker choice, and survives missing storage", () => {
    const store = memory();
    expect(readSpeakOn(() => store)).toBe(true);
    writeSpeakOn(false, () => store);
    expect(readSpeakOn(() => store)).toBe(false);
    expect(readSpeakOn(blocked)).toBe(true);
    expect(() => writeSpeakOn(false, blocked)).not.toThrow();
    expect(readSpeakOn(() => null)).toBe(true);
  });
});
