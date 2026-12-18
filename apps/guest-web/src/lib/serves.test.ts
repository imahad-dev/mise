import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { ur } from "../i18n/ur";
import { ar } from "../i18n/ar";
import { servesFigure, servesTemplate } from "./serves";

describe("servesFigure", () => {
  it("formats one number, a range, or nothing", () => {
    expect(servesFigure(null, null)).toBeNull();
    expect(servesFigure(undefined, undefined)).toBeNull();
    expect(servesFigure(2, null)).toBe("2");
    expect(servesFigure(2, 2)).toBe("2");
    expect(servesFigure(3, 4)).toBe("3–4");
  });
});

describe("servesTemplate", () => {
  it("uses Urdu's singular for one person and the plural otherwise", () => {
    expect(servesTemplate(ur.dish, "1")).toBe("{n} فرد کے لیے");
    expect(servesTemplate(ur.dish, "2")).toBe("{n} افراد کے لیے");
    expect(servesTemplate(ur.dish, "1–2")).toBe("{n} افراد کے لیے");
  });

  it("keeps one wording where the language needs no singular", () => {
    expect(servesTemplate(en.dish, "1")).toBe("Serves {n}");
    expect(servesTemplate(ar.dish, "1")).toBe("يكفي {n}");
  });
});
