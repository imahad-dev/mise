// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { BillSummary } from "../../../lib/bill";
import BillsPage from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../../lib/venue", async (original) => ({
  ...(await original<object>()),
  useVenue: () => ({ venue: { slug: "angeethi-house", currency: "PKR", role: "owner" } }),
}));

const DEVICE = Date.parse("2026-12-24T16:00:00Z");
const minutesAgo = (n: number) => new Date(DEVICE - n * 60_000).toISOString();
const bill = (table: string, over: Partial<BillSummary> = {}): BillSummary => ({
  id: table, bill_no: 1, table_label: table, status: "open", opened_at: minutesAgo(40), order_count: 1, subtotal: "1200.00",
  bill_requested_at: null, claim: null, cancelled_at: null, cancel_reason: null, ...over,
});
const row = (table: string) => screen.getByRole("button", { name: new RegExp(`^Table ${table}`) });

/** The page over these bills, on a server whose clock is `ahead` minutes ahead of this device. */
async function show(bills: BillSummary[], ahead = 0) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    new Response(JSON.stringify({ bills: url.includes("status=settled") ? [] : bills, restaurant_timezone: "Asia/Karachi" }), {
      headers: { date: new Date(Date.now() + ahead * 60_000).toUTCString() },
    }),
  ));
  render(<BillsPage />);
  await act(() => vi.advanceTimersByTimeAsync(0));
}

beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => { vi.useFakeTimers({ now: DEVICE }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("ages a request while the page is open", async () => {
  await show([bill("T1", { bill_requested_at: minutesAgo(2) }), bill("T2")]);
  const chip = () => within(row("T1")).getByText("Bill requested").parentElement!;
  expect(chip().textContent).toBe("Bill requested 2 min");
  expect(chip().className).toContain("bg-busy");
  await act(() => vi.advanceTimersByTimeAsync(61_000));
  expect(chip().textContent).toBe("Bill requested 3 min");
  expect(chip().className).toContain("bg-soon");
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(chip().textContent).toBe("Bill requested 5 min");
  expect(chip().className).toContain("bg-now");
  expect(row("T2").textContent).not.toContain("min");
});

it("ages by the server's clock, as the Floor does", async () => {
  // This tablet runs 4 minutes slow: a request made 5 minutes ago looks 1 minute old to it.
  await show([bill("T1", { bill_requested_at: minutesAgo(1) })], 4);
  expect(within(row("T1")).getByText("5 min").parentElement!.className).toContain("bg-now");
});

it("says when the list stops updating", async () => {
  await show([bill("T1")]);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
  await act(() => vi.advanceTimersByTimeAsync(40_000));
  expect(screen.queryByText(/Not updating/)).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(screen.getByText("Not updating. Last updated 9:00 pm")).toBeTruthy(); // the venue's zone
  expect(row("T1")).toBeTruthy();
});

it("does not age a cancelled bill", async () => {
  await show([bill("T1", { status: "cancelled", cancel_reason: "Duplicate", bill_requested_at: minutesAgo(30) })]);
  fireEvent.click(screen.getByRole("tab", { name: "Cancelled" }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(within(row("T1")).getByText("Bill requested").parentElement!.className).toContain("bg-busy");
  expect(row("T1").textContent).not.toMatch(/\d min/);
});

it("never shows one tab's bills, or an empty queue, under another tab that did not load", async () => {
  await show([bill("T1")]);
  let answer: (r: Response) => void = () => {};
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (answer = r))));
  fireEvent.click(screen.getByRole("tab", { name: "Cancelled" }));
  expect(screen.queryByRole("button", { name: /^Table T1/ })).toBeNull();
  expect(screen.getByText("Loading…", { ignore: "dialog *" })).toBeTruthy();
  await act(async () => { answer(Response.json({ detail: "Down for a moment" }, { status: 500 })); });
  expect(screen.getByRole("alert").textContent).toBe("Down for a moment");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
  fireEvent.click(screen.getByRole("tab", { name: "Open" }));
  fireEvent.click(screen.getByRole("tab", { name: "Counter" }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.queryByText("None")).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
});

it("counts the undo down by the server's clock", async () => {
  // This tablet runs 4 minutes slow: collected 10 seconds ago looks almost 4 minutes in the future to it.
  const collected = new Date(DEVICE + 4 * 60_000 - 10_000).toISOString();
  await show([bill("", { pickup_label: "K-001", table_label: null, order_id: "o1", order_status: "bumped", collected_at: collected })], 4);
  fireEvent.click(screen.getByRole("tab", { name: "Counter" }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole("button", { name: "Undo K-001 collected" }).textContent).toBe("Undo (50 s)");
  await act(() => vi.advanceTimersByTimeAsync(51_000));
  expect(screen.queryByRole("button", { name: "Undo K-001 collected" })).toBeNull();
});
