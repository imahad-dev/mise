import { describe, expect, it } from "vitest";
import { servesFigure } from "./serves";

describe("servesFigure", () => {
  it("formats one number, a range, or nothing", () => {
    expect(servesFigure(null, null)).toBeNull();
    expect(servesFigure(undefined, undefined)).toBeNull();
    expect(servesFigure(2, null)).toBe("2");
    expect(servesFigure(2, 2)).toBe("2");
    expect(servesFigure(3, 4)).toBe("3–4");
  });
});
