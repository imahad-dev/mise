// apps/owner-web/src/components/BrickBar.test.tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { FloorTile } from "../lib/floor";
import type { TodaySales } from "../lib/today";
import { BrickBar } from "./BrickBar";

const tile = (label: string, level: FloorTile["level"], total: string | null): FloorTile => ({
  table_id: label, label, state: "ordered", level, since: null, reason: null, reason_label: null, running_total: total,
  bill_id: null, call_id: null, sitting_open: true, waiting_for_open: false, pending_order_ids: [], pending_order_total: null, pending_order_items: null,
});
const sales = (ids: string[], usual = true): TodaySales => ({
  day: "2026-12-24", weekday: "Thursday", server_time: "", timezone: "Asia/Karachi", paid_total: String(ids.length * 100),
  bills: ids.map((id) => ({ id, label: id.toUpperCase(), amount: "100.00", settled_at: "" })), hourly: [],
  usual: usual ? { days: 4, by_now: "150.00", full_day: "1000.00", hourly: [] } : null,
  includes_simulated: false, prices_include_tax: false,
});
const moves: { onfinish?: () => void }[] = [];
const timings: { on: HTMLElement; frames: Keyframe[]; ms: unknown }[] = [];
const animate = vi.fn(function (this: HTMLElement, keyframes: Keyframe[], timing: KeyframeAnimationOptions) {
  timings.push({ on: this, frames: keyframes, ms: timing.duration });
  const move: { onfinish?: () => void } = {};
  moves.push(move);
  return move;
});
const flights = () => [...document.querySelectorAll<HTMLElement>("[data-flight]")];
const box = { left: 0, top: 0, width: 100, height: 100 } as DOMRect; // jsdom measures everything as 0
beforeEach(() => { vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(box); });
afterEach(() => { cleanup(); animate.mockClear(); moves.length = 0; timings.length = 0; flights().forEach((el) => el.remove()); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** A marker's words; on wide screens the first also names the weekday and the second its money. */
const marker = (start: RegExp) => screen.queryByText((_, el) => start.test(el?.textContent ?? "") && el!.children.length === 1 && el!.className.includes("bg-paper"));

describe("BrickBar", () => {
  it("lays paid bills first, then money on the tables, to scale", () => {
    render(<BrickBar sales={sales(["a", "b"])} tiles={[tile("T3", "red", "200.00"), tile("T9", "none", null)]} currency="PKR" />);
    const bricks = screen.getAllByTestId("brick");
    expect(bricks.map((b) => b.textContent)).toEqual(["A", "B", "T3"]);
    expect(parseFloat(bricks[0].style.width)).toBeCloseTo((100 / 1100) * 100, 1);
    expect(bricks[2].className).toContain("bg-now");
    expect(screen.getByRole("img").getAttribute("aria-label")).toMatch(/2 bills.*still on the tables.*usual Thursday/);
  });
  it("shows no markers without a usual day", () => {
    render(<BrickBar sales={sales(["a"], false)} tiles={[]} currency="PKR" />);
    expect(marker(/Usual/)).toBeNull();
  });
  it("names both markers on a usual evening", () => {
    const evening = sales(["a"]);
    evening.usual!.by_now = "660.00";
    render(<BrickBar sales={evening} tiles={[]} currency="PKR" />);
    expect(marker(/^Usual Thursday by now$/)).toBeTruthy();
    expect(marker(/^Usual close, Rs\s1,000$/)).toBeTruthy();
  });
  it("drops the 'by now' words when they would run into 'usual close'", () => {
    const late = sales(["a"]);
    late.usual!.by_now = "950.00";
    render(<BrickBar sales={late} tiles={[]} currency="PKR" />);
    expect(marker(/by now/)).toBeNull();
    expect(marker(/^Usual close, Rs\s1,000$/)).toBeTruthy();
  });
  it("moves a copy of the tile into the bar, only for a bill paid while watching", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    const { rerender } = render(<><div data-table="C" /><BrickBar sales={sales(["a"])} tiles={[]} currency="PKR" /></>);
    expect(flights()).toHaveLength(0);
    // The tile leaves in the same render: the copy starts from where it was.
    rerender(<>{null}<BrickBar sales={sales(["a", "c"])} tiles={[]} currency="PKR" /></>);
    expect(flights().map((el) => el.textContent)).toEqual(["C"]);
    const trip = timings.find((t) => t.on === flights()[0])!;
    expect(trip.ms).toBe(600);
    expect(trip.frames[0]).toMatchObject({ left: "0px", width: "100px" });
    moves.forEach((m) => m.onfinish?.());
    expect(flights()).toHaveLength(0);
    // The next refresh brings the same bills: nothing moves again.
    animate.mockClear();
    rerender(<>{null}<BrickBar sales={sales(["a", "c"])} tiles={[]} currency="PKR" /></>);
    expect(animate).not.toHaveBeenCalled();
  });
  it("lets a counter bill just appear: it has no tile", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    const { rerender } = render(<><div data-table="C" /><BrickBar sales={sales(["a"])} tiles={[]} currency="PKR" /></>);
    rerender(<><div data-table="C" /><BrickBar sales={sales(["a", "k-001"])} tiles={[]} currency="PKR" /></>);
    expect(animate).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("brick")).toHaveLength(2);
  });
  it("starts from the copy of the table that is on screen, not the hidden one", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.id === "hidden" ? ({ left: 0, top: 0, width: 0, height: 0 } as DOMRect) : ({ ...box, left: 40 } as DOMRect);
    });
    const tables = <><div id="hidden" data-table="C" /><div data-table="C" /></>;
    const { rerender } = render(<>{tables}<BrickBar sales={sales(["a"])} tiles={[]} currency="PKR" /></>);
    rerender(<>{tables}<BrickBar sales={sales(["a", "c"])} tiles={[]} currency="PKR" /></>);
    expect(timings.find((t) => t.on === flights()[0])!.frames[0]).toMatchObject({ left: "40px", width: "100px" });
  });
  it("keeps still when the visitor asked for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    const { rerender } = render(<><div data-table="C" /><BrickBar sales={sales(["a"])} tiles={[]} currency="PKR" /></>);
    rerender(<><div data-table="C" /><BrickBar sales={sales(["a", "c"])} tiles={[]} currency="PKR" /></>);
    expect(animate).not.toHaveBeenCalled();
  });
});
