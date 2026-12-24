import { describe, expect, it } from "vitest";
import { moneyTicks, runPoints } from "./RunChart";

describe("runPoints", () => {
  const day = (over: Record<number, number>) => {
    let sum = 0;
    return Array.from({ length: 24 }, (_, h) => String((sum += over[h] ?? 0)));
  };
  it("starts at the first hour with money and ends today at this minute", () => {
    const r = runPoints({ hourly: day({ 13: 200, 20: 300 }).slice(0, 22), usual: day({ 14: 100, 22: 50 }), minute: 20 });
    expect(r.from).toBe(13);
    expect(r.today[0]).toEqual([13, 0]);
    expect(r.today[1]).toEqual([14, 200]); // a total at the end of the hour that starts at 13
    expect(r.today.at(-1)).toEqual([21 + 20 / 60, 500]);
    expect(r.usual.at(-1)).toEqual([r.to, 150]);
    expect(r.max).toBe(500);
  });
  it("has nothing to draw on a day without money", () => {
    expect(runPoints({ hourly: ["0", "0"], usual: null, minute: 5 }).today).toEqual([]);
  });
  it("draws only the usual day before its first hour with money", () => {
    const r = runPoints({ hourly: ["0", "0", "0"], usual: day({ 12: 100, 22: 50 }), minute: 30 });
    expect(r.today).toEqual([]);
    expect([r.from, r.to]).toEqual([12, 23]);
  });
});

describe("moneyTicks", () => {
  it("picks round amounts that reach the highest total", () => {
    expect(moneyTicks(97_500)).toEqual([0, 50_000, 100_000]);
    expect(moneyTicks(4_750.5)).toEqual([0, 2_000, 4_000, 6_000]);
    expect(moneyTicks(3)).toEqual([0, 1, 2, 3]);
  });
});
