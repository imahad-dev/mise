// @vitest-environment jsdom
import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TodaySales } from "../lib/today";
import { RunChart, moneyTicks, runPoints } from "./RunChart";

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

describe("RunChart", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  /** Running totals from what each hour took. */
  const totals = (over: Record<number, number>, hours = 24) => {
    let sum = 0;
    return Array.from({ length: hours }, (_, h) => String((sum += over[h] ?? 0)));
  };
  const sales = (hourly: string[], usual: string[] | null, over: Partial<TodaySales> = {}): TodaySales => ({
    day: "2026-12-24", weekday: "Thursday", server_time: "2026-12-24T00:20:00Z", timezone: "Etc/UTC", paid_total: hourly.at(-1)!, bills: [], hourly,
    usual: usual && { days: 4, by_now: usual[hourly.length - 1], full_day: usual[23], hourly: usual }, includes_simulated: false, prices_include_tax: false, ...over,
  });
  const num = (e: Element, name: string) => Number(e.getAttribute(name));
  const svg = () => screen.getByRole("img");
  /** Reads a line back as hours and money, using the chart's own axes. */
  function read(line: string, from: number, to: number) {
    const rules = [...svg().querySelectorAll("line")];
    const [zero, top] = [num(rules[0], "y1"), num(rules.at(-1)!, "y1")];
    const [left, right] = [num(rules[0], "x1"), num(rules[0], "x2")];
    const max = Number([...svg().querySelectorAll("text")][rules.length - 1].textContent!.replace("K", "000"));
    const d = svg().querySelector(`path.${line}`)!.getAttribute("d")!;
    return [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(([, x, y]) => [
      from + ((Number(x) - left) / (right - left)) * (to - from),
      ((zero - Number(y)) / (zero - top)) * max,
    ]);
  }
  const name = (text: string) => screen.getByText(text);

  it("draws today and the usual day, each from its own money and under its own name", () => {
    render(<RunChart sales={sales(totals({ 12: 100, 14: 300 }, 16), totals({ 12: 200, 18: 600 }))} currency="GBP" />);
    const today = read("stroke-terracotta", 12, 19);
    expect(today.map(([, v]) => Math.round(v))).toEqual([0, 100, 100, 400, 400]);
    expect(today.at(-1)![0]).toBeCloseTo(15 + 20 / 60, 1); // twenty past, not the end of the hour
    const usual = read("stroke-field", 12, 19);
    expect(usual.map(([, v]) => Math.round(v))).toEqual([0, 200, 200, 200, 200, 200, 200, 800]);
    const dot = svg().querySelector("circle")!;
    expect(Math.abs(num(name("Today"), "x") - num(dot, "cx"))).toBeLessThan(20);
    expect(Math.abs(num(name("Today"), "y") - num(dot, "cy"))).toBeLessThan(30);
    expect(num(name("Usual Thursday"), "x")).toBe(num(svg().querySelector("line")!, "x2"));
  });

  it("measures itself when the first money comes in later", () => {
    const seen: Element[] = [];
    let fire = () => {};
    vi.stubGlobal("ResizeObserver", class {
      constructor(cb: (e: unknown[]) => void) {
        fire = () => seen.length && cb([{ contentRect: { width: 358 } }]);
      }
      observe(e: Element) {
        seen.push(e);
      }
      disconnect() {}
    });
    const { rerender } = render(<RunChart sales={sales(totals({}, 16), null)} currency="PKR" />);
    expect(screen.queryByRole("img")).toBeNull();
    act(fire);
    rerender(<RunChart sales={sales(totals({ 15: 100 }, 16), null)} currency="PKR" />);
    expect(svg().getAttribute("viewBox")).toMatch(/^0 0 358 /);
  });

  it("keeps both names inside the chart and off the hours", () => {
    const usual = totals({ 12: 600 });
    const cases: [string[], string[]][] = [
      [totals({ 12: 985 }, 24), usual], // near the top line, far ahead
      [totals({ 12: 0 }, 24), usual], // nothing all day
      [totals({ 12: 3 }, 24), usual], // next to nothing
      [totals({ 12: 3 }, 16), usual],
      [totals({ 12: 599 }, 24), usual],
      [totals({ 12: 610 }, 24), usual],
    ];
    for (const [hourly, u] of cases) {
      // The last hour is 23:20, so today's name has no room on its right.
      render(<RunChart sales={sales(hourly, u)} currency="GBP" />);
      const axis = num(svg().querySelector("line")!, "y1");
      const [today, normal] = [num(name("Today"), "y"), num(name("Usual Thursday"), "y")];
      for (const y of [today, normal]) {
        expect(y, `${hourly.at(-1)}`).toBeGreaterThanOrEqual(16);
        expect(y, `${hourly.at(-1)}`).toBeLessThanOrEqual(axis - 4);
      }
      if (hourly.length === 24) expect(Math.abs(today - normal), `${hourly.at(-1)}`).toBeGreaterThanOrEqual(15);
      cleanup();
    }
  });

  it("says aloud whether tax is in the money", () => {
    const day = sales(totals({ 12: 100 }, 16), null);
    render(<RunChart sales={day} currency="GBP" />);
    expect(svg().getAttribute("aria-label")).toBe("£100.00 paid so far today, before any tax or service charge.");
    cleanup();
    render(<RunChart sales={{ ...day, prices_include_tax: true }} currency="GBP" />);
    expect(svg().getAttribute("aria-label")).toBe("£100.00 paid so far today, incl. VAT, before any service charge.");
  });
});
