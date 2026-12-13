import { describe, expect, it } from "vitest";
import { pathInLanguage } from "./switch-language";

describe("pathInLanguage", () => {
  it("swaps only the leading language segment", () => {
    expect(pathInLanguage("/en/menu", "ur")).toBe("/ur/menu");
    expect(pathInLanguage("/ar/orders/123", "en")).toBe("/en/orders/123");
    expect(pathInLanguage("/en", "ar")).toBe("/ar");
  });
});
