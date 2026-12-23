// apps/owner-web/src/lib/today.test.ts
import { describe, expect, it } from "vitest";
import type { FloorTile } from "./floor";
import { barScale, compareText, minutesText, needYou, newlyPaid, tileAction, tileWords, wallOrder } from "./today";

const tile = (over: Partial<FloorTile>): FloorTile => ({
  table_id: over.label ?? "t", label: "T1", state: "free", level: "none", since: null, reason: null, reason_label: null,
  running_total: null, bill_id: null, call_id: null, sitting_open: false, waiting_for_open: false,
  pending_order_ids: [], pending_order_total: null, pending_order_items: null, ...over,
});
const rs = (n: number) => `Rs ${n}`;

describe("tiles", () => {
  it.each([
    [{ state: "free" }, "Free", "open"],
    [{ state: "seated", waiting_for_open: true }, "Guests waiting to order", "open"],
    [{ state: "seated", sitting_open: true }, "No order yet", null],
    [{ state: "ordered" }, "In the kitchen", null],
    [{ state: "served" }, "Eating", null],
    [{ state: "approval_needed" }, "First order to approve", "approve"],
    [{ state: "called", call_id: "c", reason_label: "Water, please" }, "Water, please", "done"],
    [{ state: "called", call_id: "c" }, "Waiter called", "done"],
    [{ state: "paying", bill_id: "b" }, "Wants to pay", "settle"],
    [{ state: "needs_clearing" }, "Needs clearing", "clear"],
  ] as [Partial<FloorTile>, string, string | null][])("%o reads %s", (over, words, action) => {
    expect(tileWords(tile(over))).toBe(words);
    expect(tileAction(tile(over))).toBe(action);
  });
  it("keeps tables in label order whatever their urgency", () => {
    const wall = wallOrder([tile({ label: "T10" }), tile({ label: "T2", level: "red" }), tile({ label: "F1" })]);
    expect(wall.map((t) => t.label)).toEqual(["F1", "T2", "T10"]);
  });
  it("lists the tables that need someone: red first, then the longest wait", () => {
    const list = needYou([
      tile({ label: "A", level: "amber", since: "2026-12-24T16:00:00Z" }),
      tile({ label: "B", level: "red", since: "2026-12-24T16:10:00Z" }),
      tile({ label: "C", level: "red", since: "2026-12-24T16:05:00Z" }),
      tile({ label: "D" }),
    ]);
    expect(list.map((t) => t.label)).toEqual(["C", "B", "A"]);
  });
  it("says waits in whole minutes", () => {
    expect(minutesText(59_000)).toBe("0 min");
    expect(minutesText(21 * 60_000 + 5_000)).toBe("21 min");
  });
});

describe("sales words", () => {
  const usual = (by_now: string) => ({ days: 4, by_now, full_day: "1000", hourly: [] });
  it("compares in plain words", () => {
    expect(compareText(1200, usual("1000"), "Thursday", rs)).toEqual({ text: "Rs 200 ahead of a usual Thursday", ahead: true });
    expect(compareText(700, usual("1000"), "Thursday", rs)).toEqual({ text: "Rs 300 behind a usual Thursday", ahead: false });
    expect(compareText(1020, usual("1000"), "Thursday", rs)).toEqual({ text: "About the same as a usual Thursday", ahead: false });
    expect(compareText(0, usual("0"), "Thursday", rs).text).toBe("About the same as a usual Thursday");
    expect(compareText(50, null, "Thursday", rs).text).toBe("Not enough past Thursdays to compare yet");
  });
});

describe("bricks", () => {
  it("fits the usual close and everything paid or still on the tables", () => {
    expect(barScale(700, 200, 1000)).toBeCloseTo(1100);
    expect(barScale(900, 300, 1000)).toBeCloseTo(1320);
    expect(barScale(0, 0, null)).toBe(1); // never divides by zero
  });
  it("animates only bills paid since the last look", () => {
    const bills = [{ id: "a" }, { id: "b" }];
    expect(newlyPaid(null, bills)).toEqual([]); // first load
    expect(newlyPaid(new Set(["a"]), bills)).toEqual(["b"]);
  });
});
