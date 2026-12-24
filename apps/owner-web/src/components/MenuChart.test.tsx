// @vitest-environment jsdom
import React from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DailyBrief, MenuEngineeringItem } from "../lib/analytics";
import { MenuChart } from "./MenuChart";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (name: string, units: number, unit_margin: number, menu_class: string) =>
  ({ item_id: name, option_id: null, name, units, weekly_units: units / 4, revenue: units * 5, unit_margin, contribution: 0, menu_class }) as MenuEngineeringItem;
const brief = {
  currency: "GBP", prices_include_tax: true, thresholds: { median_units: 20, median_unit_margin: 2 },
  menu_engineering: [row("Naan", 40, 3, "star"), row("Cola", 10, 1, "dog")],
} as DailyBrief;

describe("MenuChart", () => {
  it("draws a dot for every dish, further right for more sold and higher for more kept", () => {
    render(<MenuChart brief={brief} />);
    const [naan, cola] = [...screen.getByRole("img").querySelectorAll("circle")].map((c) => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))]);
    expect(naan[0]).toBeGreaterThan(cola[0]);
    expect(naan[1]).toBeLessThan(cola[1]);
  });

  it("says which columns leave VAT out", () => {
    render(<MenuChart brief={brief} />);
    const heads = within(screen.getByRole("table", { name: "Sells well, earns well" })).getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual(["Sells well, earns well", "Sold", "Sales (excl. VAT)", "You keep on each (excl. VAT)"]);
  });

  it("stacks the corner names where two do not fit side by side", () => {
    let fire: (width: number) => void = () => {};
    vi.stubGlobal("ResizeObserver", class {
      constructor(cb: (e: unknown[]) => void) {
        fire = (width) => cb([{ contentRect: { width } }]);
      }
      observe() {}
      disconnect() {}
    });
    render(<MenuChart brief={brief} />);
    const lines = () => screen.getByRole("img").querySelectorAll("tspan").length;
    act(() => fire(358));
    expect(lines()).toBe(0);
    act(() => fire(288));
    expect(lines()).toBe(8);
  });
});
