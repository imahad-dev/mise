import { describe, expect, it } from "vitest";
import {
  elapsed,
  isStale,
  keepGiveKey,
  newGiveKey,
  orderSummary,
  payForwardText,
} from "./floor";

describe("floor helpers", () => {
  it("says how many pay-it-forward chai are waiting", () => {
    expect(payForwardText(0)).toBe("No chai waiting");
    expect(payForwardText(3)).toBe("Pay-it-forward chai: 3 waiting");
  });
  it("retries a give with the same key until the server answered for sure", () => {
    expect(keepGiveKey("network")).toBe(true);
    expect(keepGiveKey(502)).toBe(true);
    expect(keepGiveKey(200)).toBe(false);
    expect(keepGiveKey(409)).toBe(false);
    expect(newGiveKey()).not.toBe(newGiveKey());
  });
  it("measures elapsed time on the server clock", () => {
    const since = "2026-10-25T12:00:00Z";
    const server = "2026-10-25T12:05:00Z";
    const loadedAt = Date.parse("2026-10-25T12:15:00Z"); // client clock 10 min fast
    expect(elapsed(since, server, loadedAt + 3_000, loadedAt)).toBe(303_000);
    expect(elapsed("2026-10-25T12:06:00Z", server, loadedAt, loadedAt)).toBe(0);
  });
  it("sums up a waiting order in plain words", () => {
    expect(orderSummary(1, "Rs 300")).toBe("1 item · Rs 300");
    expect(orderSummary(3, "Rs 1,200")).toBe("3 items · Rs 1,200");
  });
  it("warns only after 45 s without a successful load", () => {
    expect(isStale(45_000)).toBe(false);
    expect(isStale(45_001)).toBe(true);
  });
});
