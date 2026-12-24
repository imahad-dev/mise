// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { FloorTile } from "../../lib/floor";
import TodayPage from "./page";

const { state, venueValue } = vi.hoisted(() => ({
  state: { fetchState: null as null | (() => Promise<unknown>), data: null as unknown },
  venueValue: { venue: { slug: "v", currency: "PKR", role: "owner" } },
}));
vi.mock("../../lib/venue", () => ({ useVenue: () => venueValue, useSlugRef: () => ({ current: "v" }) }));
vi.mock("../../components/BillSheet", () => ({ BillSheet: () => null }));
vi.mock("../../hooks/use-sse", () => ({
  useSse: (o: { fetchState: () => Promise<unknown> }) => {
    const [data, setData] = React.useState<unknown>(null);
    React.useEffect(() => { void o.fetchState().then(setData, () => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    state.fetchState = o.fetchState;
    return { data, error: null, refetch: async () => {} };
  },
}));

const tile = (over: Partial<FloorTile>): FloorTile => ({
  table_id: over.label!, label: "", state: "ordered", level: "none", since: null, reason: null, reason_label: null, running_total: null,
  bill_id: null, call_id: null, sitting_open: true, waiting_for_open: false, pending_order_ids: [], pending_order_total: null, pending_order_items: null, ...over,
});
const floor = {
  tiles: [tile({ label: "T2" }), tile({ label: "T1", state: "free", sitting_open: false }), tile({ label: "T6", state: "paying", level: "red", bill_id: "b", running_total: "7180.00" })],
  counts: { red: 1, amber: 0 }, thresholds: {}, server_time: "2026-12-24T16:20:00Z", service_extra_label: null, pay_forward_balance: 0,
};
const sales = {
  day: "2026-12-24", weekday: "Thursday", server_time: "2026-12-24T16:20:00Z", timezone: "Asia/Karachi", paid_total: "71840.00",
  bills: [{ id: "x", label: "T1", amount: "71840.00", settled_at: "2026-12-24T15:00:00Z" }], hourly: [],
  usual: { days: 4, by_now: "64540.00", full_day: "97500.00", hourly: [] }, includes_simulated: false, prices_include_tax: false,
};
const asked: string[] = [];
function serve(over: Record<string, Response> = {}) {
  asked.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = url.replace("/api/restaurants/v", "");
    asked.push(path);
    return over[path] ?? new Response(JSON.stringify(
      path === "/floor" ? floor : path === "/today" ? sales : path === "/reviews" ? { timezone: "UTC", reviews: [] } : { orders: [] },
    ));
  }));
}
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); venueValue.venue.role = "owner"; });

describe("Today", () => {
  it("leads with sales, the comparison and the room", async () => {
    serve();
    render(<TodayPage />);
    expect(await screen.findByText(/71,840/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Thursday 24 December");
    expect(screen.getByText(/7,300 ahead of a usual Thursday/)).toBeTruthy();
    expect(screen.getByText(/2 of 3 tables busy/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
  });
  it("keeps the room when sales fail", async () => {
    serve({ "/today": new Response("{}", { status: 500 }) });
    render(<TodayPage />);
    expect(await screen.findByText("Couldn't load sales. Trying again.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
  });
  it("never asks for sales or reviews as staff", async () => {
    venueValue.venue.role = "staff";
    serve();
    render(<TodayPage />);
    await screen.findByRole("region", { name: "Tables" });
    expect(asked).not.toContain("/today");
    expect(asked).not.toContain("/reviews");
    expect(screen.queryByText(/still on the tables|ahead of|Newest reviews/)).toBeNull();
    expect(screen.queryByTestId("brick")).toBeNull();
  });
  it("lists on a phone exactly the tables in the Floor count, each with one button", async () => {
    serve();
    render(<TodayPage />);
    const heading = await screen.findByRole("heading", { name: "1 table needs you" });
    const row = within(heading.nextElementSibling as HTMLElement);
    expect(row.getAllByRole("listitem")).toHaveLength(1);
    expect(row.getByRole("button", { name: "Settle bill, T6" })).toBeTruthy();
  });
  it("keeps sales and the kitchen when the floor fails", async () => {
    serve({ "/floor": new Response("{}", { status: 500 }) });
    render(<TodayPage />);
    expect(await screen.findByText("Couldn't load the tables. Trying again.")).toBeTruthy();
    expect(screen.getByText(/71,840/)).toBeTruthy();
    expect(screen.queryByText(/still on the tables/)).toBeNull(); // unknown, not zero
    expect(screen.getByText("Nothing cooking right now.")).toBeTruthy();
  });
  it("keeps the last room when a later load fails, so the stale bar can say so", async () => {
    serve();
    render(<TodayPage />);
    await screen.findByRole("region", { name: "Tables" });
    serve({ "/floor": new Response("{}", { status: 500 }) });
    await expect(state.fetchState!()).rejects.toThrow();
  });
  it("offers another try when reviews fail, and leaves the rest alone", async () => {
    serve({ "/reviews": new Response("{}", { status: 500 }) });
    render(<TodayPage />);
    expect(await screen.findByText(/Couldn't load reviews/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
    serve();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No reviews yet/)).toBeTruthy();
  });
  it("says when it stopped updating, after 45 seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve();
    render(<TodayPage />);
    await screen.findByRole("region", { name: "Tables" });
    act(() => void vi.advanceTimersByTime(40_000));
    expect(screen.queryByText(/Not updating/)).toBeNull();
    act(() => void vi.advanceTimersByTime(7_000));
    expect(screen.getByText(/Not updating. Last updated/)).toBeTruthy();
  });
  it("shows the five oldest orders and links to the rest", async () => {
    const orders = Array.from({ length: 7 }, (_, i) => ({
      id: `o${i}`, status: "placed", placed_at: "2026-12-24T16:00:00Z", table_label: `T${i}`,
      items: [{ quantity: 2, kitchen_name: "Naan", option_label: null }],
    }));
    serve({ "/kitchen/orders": new Response(JSON.stringify({ orders })) });
    render(<TodayPage />);
    expect((await screen.findByRole("link", { name: "2 more" })).getAttribute("href")).toBe("/kitchen");
    expect(screen.getAllByText("2 Naan")).toHaveLength(5);
  });
});
