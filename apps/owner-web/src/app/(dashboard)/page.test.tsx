// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { BillDetail } from "../../lib/bill";
import type { BillSheetProps } from "../../components/BillSheet";
import type { FloorTile } from "../../lib/floor";
import TodayPage from "./page";

const { venueValue, sheet } = vi.hoisted(() => ({
  venueValue: { venue: { slug: "v", currency: "PKR", role: "owner" } },
  sheet: { props: null as null | BillSheetProps },
}));
vi.mock("../../lib/venue", () => ({ useVenue: () => venueValue, useSlugRef: (slug: string) => ({ current: slug }) }));
vi.mock("../../components/BillSheet", () => ({ BillSheet: (props: BillSheetProps) => { sheet.props = props; return null; } }));

/** The page runs on the real useSse; this is its stream. */
class Stream {
  static last: Stream;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onerror?: () => void;
  constructor(public url: string) { Stream.last = this; }
  close() {}
}
const say = (event: string) => act(() => Stream.last.onmessage?.({ data: JSON.stringify({ event }) }));

const tile = (over: Partial<FloorTile>): FloorTile => ({
  table_id: over.label!, label: "", state: "ordered", level: "none", since: null, reason: null, reason_label: null, running_total: null,
  bill_id: null, call_id: null, sitting_open: true, waiting_for_open: false, pending_order_ids: [], pending_order_total: null, pending_order_items: null, ...over,
});
const floor = {
  tiles: [tile({ label: "T2" }), tile({ label: "T1", state: "free", sitting_open: false }), tile({ label: "T6", state: "paying", level: "red", bill_id: "b", running_total: "7180.00" })],
  counts: { red: 1, amber: 0 }, thresholds: {}, server_time: "2026-12-24T16:20:00Z", timezone: "Asia/Karachi", service_extra_label: null, pay_forward_balance: 0,
};
const sales = {
  day: "2026-12-24", weekday: "Thursday", server_time: "2026-12-24T16:20:00Z", timezone: "Asia/Karachi", paid_total: "71840.00",
  bills: [{ id: "x", label: "T1", amount: "71840.00", settled_at: "2026-12-24T15:00:00Z" }], hourly: [],
  usual: { days: 4, by_now: "64540.00", full_day: "97500.00", hourly: [] }, includes_simulated: false, prices_include_tax: false,
};
const asked: string[] = [];
type Answer = Response | object | Promise<Response>;
/** `over` replaces an answer for the rest of the test; a promise is a slow one. */
function serve(over: Record<string, Answer> = {}) {
  asked.length = 0;
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = url.replace(/^\/api\/restaurants\/[^/]+/, "");
    asked.push(path);
    const body = over[path] ?? (
      path === "/floor" ? floor : path === "/today" ? sales : path === "/reviews" ? { timezone: "UTC", reviews: [] } : { orders: [] }
    );
    if (body instanceof Promise) return body;
    return body instanceof Response ? body.clone() : new Response(JSON.stringify(body));
  }));
}
const down = () => new Response("{}", { status: 500 });
const never = () => new Promise<Response>(() => {});
const count = (path: string) => asked.filter((p) => p === path).length;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const flights = () => [...document.querySelectorAll("[data-flight]")].map((el) => el.textContent);
/** jsdom has no layout or animations: every tile gets a size, and flights stay in the page. */
function motion() {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 100, height: 100, bottom: 100 } as DOMRect);
  HTMLElement.prototype.animate = (() => ({})) as unknown as typeof HTMLElement.prototype.animate;
}
afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-flight]").forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  venueValue.venue = { slug: "v", currency: "PKR", role: "owner" };
});

const dish = (over: object) => ({ id: "i1", quantity: 1, kitchen_name: "Naan", allergen_verified: true, matched_allergens: [], ...over });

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
    serve({ "/today": down() });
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
    serve({ "/floor": down() });
    render(<TodayPage />);
    expect(await screen.findByText("Couldn't load the tables. Trying again.")).toBeTruthy();
    expect(screen.getByText(/71,840/)).toBeTruthy();
    expect(screen.queryByText(/still on the tables/)).toBeNull(); // unknown, not zero
    expect(screen.getByText("Nothing cooking right now.")).toBeTruthy();
  });
  it("keeps the last room when later loads fail, until the stale bar gives the server's time", async () => {
    vi.useFakeTimers();
    serve({ "/today": { ...sales, timezone: "America/New_York" } });
    render(<TodayPage />);
    await wait(0);
    serve({ "/floor": down() });
    await wait(44_000);
    expect(count("/floor")).toBe(1);
    expect(screen.queryByText(/Not updating/)).toBeNull();
    await wait(3_000);
    expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
    expect(screen.getByText("Not updating. Last updated 11:20 am")).toBeTruthy(); // the venue's zone and the server's clock
    serve();
    await wait(15_000);
    expect(screen.queryByText(/Not updating/)).toBeNull();
  });
  it("offers another try when reviews fail, and leaves the rest alone", async () => {
    serve({ "/reviews": down() });
    render(<TodayPage />);
    expect(await screen.findByText(/Couldn't load reviews/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
    serve();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No reviews yet/)).toBeTruthy();
  });
  it("shows the five oldest orders and links to the rest", async () => {
    const orders = Array.from({ length: 7 }, (_, i) => ({
      id: `o${i}`, status: "placed", placed_at: "2026-12-24T16:00:00Z", table_label: `T${i}`,
      allergens_to_avoid: [], items: [dish({ quantity: 2 })],
    }));
    serve({ "/kitchen/orders": { orders } });
    render(<TodayPage />);
    expect((await screen.findByRole("link", { name: "2 more" })).getAttribute("href")).toBe("/kitchen");
    expect(screen.getAllByText("2 Naan")).toHaveLength(5);
  });
  it("shows the venue's own time, not the device's", async () => {
    serve({ "/today": { ...sales, timezone: "America/New_York" }, "/floor": { ...floor, timezone: "America/New_York" } });
    render(<TodayPage />);
    expect(await screen.findByText(/^11:20 am, 2 of 3 tables busy/)).toBeTruthy();
  });
  it("uses the floor's timezone for staff and when sales fail", async () => {
    const late = { ...floor, server_time: "2026-12-24T14:20:00Z", timezone: "Pacific/Auckland" }; // already Friday there
    venueValue.venue.role = "staff";
    serve({ "/floor": late });
    render(<TodayPage />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Friday 25 December");
    expect(screen.getByText(/^3:20 am/)).toBeTruthy();
    cleanup();
    venueValue.venue.role = "owner";
    serve({ "/floor": late, "/today": down() });
    render(<TodayPage />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Friday 25 December");
  });
  it("says what the money is", async () => {
    serve({ "/today": { ...sales, includes_simulated: true, prices_include_tax: true } });
    render(<TodayPage />);
    expect(await screen.findByText(/Money paid today, incl. VAT, before any service charge. Simulated data: /)).toBeTruthy();
    expect(screen.queryByText("No bills paid yet today")).toBeNull();
    cleanup();
    serve({ "/today": { ...sales, bills: [], paid_total: "0" } });
    render(<TodayPage />);
    expect(await screen.findByText("No bills paid yet today")).toBeTruthy();
    expect(screen.getByText("Money paid today, before any tax or service charge.")).toBeTruthy();
    expect(screen.queryByText(/VAT|Simulated/)).toBeNull();
  });
  it("leaves unknown money out of the bar's description", async () => {
    serve({ "/floor": down() });
    render(<TodayPage />);
    const bar = await screen.findByRole("img");
    expect(bar.getAttribute("aria-label")).toMatch(/paid on 1 bill\. A usual/);
  });
  it("asks an owner without tables to add them", async () => {
    serve({ "/floor": { ...floor, tiles: [] } });
    render(<TodayPage />);
    expect((await screen.findByRole("link", { name: "Add your tables" })).getAttribute("href")).toBe("/tables");
  });
  it("says when the kitchen fails", async () => {
    serve({ "/kitchen/orders": down() });
    render(<TodayPage />);
    expect(await screen.findByText("Couldn't load the kitchen. Trying again.")).toBeTruthy();
  });
  it("lists only what is still cooking", async () => {
    const order = (status: string, name: string) => ({ id: name, status, placed_at: "2026-12-24T16:11:00Z", table_label: "T2", allergens_to_avoid: [], items: [dish({ kitchen_name: name })] });
    serve({ "/kitchen/orders": { orders: [order("bumped", "Raita"), order("placed", "Naan")] } });
    render(<TodayPage />);
    expect(await screen.findByText("1 Naan")).toBeTruthy();
    expect(screen.getByText("9 min")).toBeTruthy();
    expect(screen.queryByText("1 Raita")).toBeNull();
  });
  it("names the guest's allergies on what is cooking, and only there", async () => {
    const order = (id: string, avoid: string[]) => ({
      id, status: "placed", placed_at: "2026-12-24T16:11:00Z", table_label: id, allergens_to_avoid: avoid, items: [dish({})],
    });
    serve({ "/kitchen/orders": { orders: [order("T2", ["milk", "tree_nuts"]), order("T3", [])] } });
    render(<TodayPage />);
    const allergies = await screen.findAllByText(/^Guest allergies/);
    expect(allergies.map((el) => el.textContent)).toEqual(["Guest allergies: milk, tree nuts"]);
    expect(allergies[0].closest("li")!.textContent).toContain("T2");
  });
  it("warns about each cooking dish that contains a named allergen or was never checked for it", async () => {
    const order = {
      id: "o1", status: "placed", placed_at: "2026-12-24T16:11:00Z", table_label: "T2", allergens_to_avoid: ["milk", "tree_nuts"],
      items: [
        dish({ id: "a", kitchen_name: "Korma", allergen_verified: false, matched_allergens: ["milk"] }),
        dish({ id: "b", kitchen_name: "Naan" }),
      ],
    };
    serve({ "/kitchen/orders": { orders: [order] } });
    render(<TodayPage />);
    expect(await screen.findByText("Korma contains milk")).toBeTruthy();
    expect(screen.getByText("Korma not checked: may contain tree nuts")).toBeTruthy();
    expect(screen.queryByText(/^Naan (contains|not checked)/)).toBeNull();
  });
  it("on a phone, sends late food to the kitchen and lists no table twice", async () => {
    serve({ "/floor": { ...floor, tiles: [tile({ label: "T2", level: "red" }), tile({ label: "T3", state: "served" }), tile({ label: "T4", state: "needs_clearing" })] } });
    render(<TodayPage />);
    const need = within((await screen.findByRole("heading", { name: "1 table needs you" })).nextElementSibling as HTMLElement);
    expect(need.getByRole("link", { name: "Kitchen" }).getAttribute("href")).toBe("/kitchen");
    const others = within(screen.getByRole("heading", { name: "The other tables" }).nextElementSibling as HTMLElement);
    expect(others.getAllByRole("listitem").map((el) => el.dataset.table)).toEqual(["T3", "T4"]);
    expect(screen.getByText(/2 of 3 tables busy/)).toBeTruthy(); // T4's guests have left
  });

  describe("buttons", () => {
    const cases: [string, Partial<FloorTile>, string, object | undefined][] = [
      ["Open table, T9", { state: "free", sitting_open: false }, "/tables/T9/sitting", undefined],
      ["Approve, T9", { state: "approval_needed", pending_order_ids: ["o1", "o2"] }, "/tables/T9/approve", { order_ids: ["o1", "o2"] }],
      ["Mark done, T9", { state: "called", call_id: "c1" }, "/service-calls/c1/resolve", undefined],
      ["Mark cleared, T9", { state: "needs_clearing" }, "/tables/T9/clear", undefined],
    ];
    it.each(cases)("%s sends its own request and reloads", async (name, over, path, body) => {
      serve({ "/floor": { ...floor, tiles: [tile({ label: "T9", ...over })] }, [path]: { code: null } });
      render(<TodayPage />);
      const button = await screen.findByRole("button", { name });
      const before = count("/floor");
      fireEvent.click(button);
      await waitFor(() => expect(count("/floor")).toBe(before + 1));
      const sent = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method);
      expect(sent.map(([url, init]) => [url, init!.method, init!.body])).toEqual([[`/api/restaurants/v${path}`, "POST", body && JSON.stringify(body)]]);
      await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    });
    it("Settle bill opens that bill; settling closes the sheet and reloads", async () => {
      serve();
      render(<TodayPage />);
      fireEvent.click((await screen.findAllByRole("button", { name: "Settle bill, T6" }))[0]);
      expect(sheet.props).toMatchObject({ slug: "v", billId: "b" });
      const before = count("/today");
      act(() => sheet.props!.onSettled({} as BillDetail));
      expect(sheet.props!.billId).toBeNull();
      await waitFor(() => expect(count("/today")).toBe(before + 1));
    });
    it("a bill message reloads the open sheet; others do not", async () => {
      serve();
      render(<TodayPage />);
      await screen.findByRole("region", { name: "Tables" });
      const before = sheet.props!.version;
      say("table_opened");
      expect(sheet.props!.version).toBe(before);
      say("bill_requested");
      expect(sheet.props!.version).toBe(before + 1);
    });
  });

  describe("slow answers", () => {
    it("shows usable tables however slow the rest is", async () => {
      vi.useFakeTimers();
      serve({ "/today": never(), "/kitchen/orders": never() });
      render(<TodayPage />);
      await wait(1_100);
      expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
      expect(screen.getByText("Loading sales")).toBeTruthy();
      expect(screen.queryByText(/Couldn't load/)).toBeNull();
      const open = screen.getByRole("button", { name: "Open table, T1" });
      fireEvent.click(open);
      expect(open.hasAttribute("disabled")).toBe(true);
      await wait(1_100);
      expect(open.hasAttribute("disabled")).toBe(false);
      // Messages all the while: the tables keep up, and slow requests do not pile up.
      for (let i = 0; i < 20; i++) { say("order_placed"); await wait(500); }
      expect(count("/floor")).toBeGreaterThan(10);
      expect(count("/today")).toBe(1);
      expect(count("/kitchen/orders")).toBe(1);
    });
    it("adds late sales and orders when they come", async () => {
      vi.useFakeTimers();
      let answer: (r: Response) => void = () => {};
      serve({ "/today": new Promise<Response>((r) => (answer = r)) });
      render(<TodayPage />);
      await wait(1_100);
      expect(screen.queryByRole("img")).toBeNull();
      answer(new Response(JSON.stringify(sales)));
      await wait(0);
      expect(screen.getByRole("img")).toBeTruthy();
      expect(count("/floor")).toBe(1);
    });
    it("asks again after a slow answer when something changed meanwhile", async () => {
      vi.useFakeTimers();
      let answer: (r: Response) => void = () => {};
      serve({ "/today": new Promise<Response>((r) => (answer = r)) });
      render(<TodayPage />);
      await wait(1_100);
      say("bill_settled");
      await wait(300);
      say("bill_settled");
      await wait(300);
      expect(count("/today")).toBe(1);
      serve({ "/today": { ...sales, paid_total: "80000.00" } });
      answer(new Response(JSON.stringify(sales)));
      await wait(1_100);
      expect(screen.getByText(/80,000/)).toBeTruthy();
      expect(count("/today")).toBe(1); // one more for both messages
    });
    it("never shows the last venue's late sales", async () => {
      vi.useFakeTimers();
      let answer: (r: Response) => void = () => {};
      serve({ "/today": new Promise<Response>((r) => (answer = r)) });
      const { rerender } = render(<TodayPage />);
      await wait(1_100);
      serve({ "/today": never() });
      venueValue.venue = { ...venueValue.venue, slug: "w" };
      rerender(<TodayPage />);
      await wait(1_100);
      answer(new Response(JSON.stringify(sales)));
      await wait(0);
      expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
      expect(screen.queryByRole("img")).toBeNull();
    });
    it("keeps the message, not the empty shapes, when the first tables fail", async () => {
      vi.useFakeTimers();
      serve({ "/floor": down() });
      render(<TodayPage />);
      act(() => Stream.last.onopen?.());
      for (let i = 0; i < 6; i++) { say("order_placed"); await wait(300); }
      expect(screen.getByText("Couldn't load the tables. Trying again.")).toBeTruthy();
      serve({ "/floor": down(), "/today": { ...sales, paid_total: "80000.00" } });
      say("order_placed");
      await wait(300);
      expect(screen.getByText(/80,000/)).toBeTruthy(); // sales go on without them
    });
  });

  describe("the flight", () => {
    const paid = (id: string, over: object = {}) => ({ ...sales, ...over, bills: [...sales.bills, { id, label: "T6", amount: "7180.00", settled_at: "" }] });
    const cleared = { ...floor, tiles: [tile({ label: "T6", state: "needs_clearing" })] };
    it("starts in the render that changes the table", async () => {
      vi.useFakeTimers();
      motion();
      let answer: (r: Response) => void = () => {};
      serve();
      render(<TodayPage />);
      await wait(0);
      expect(flights()).toEqual([]); // bills already there on opening
      serve({ "/floor": cleared, "/today": new Promise<Response>((r) => (answer = r)) });
      say("bill_settled");
      await wait(900);
      expect(screen.queryByText("Needs clearing")).toBeNull(); // the tables wait a moment for sales
      answer(new Response(JSON.stringify(paid("new"))));
      await wait(0);
      expect(screen.getAllByText("Needs clearing")).toHaveLength(2);
      expect(flights()).toEqual(["T6"]);
    });
    it("rests at midnight and on a venue change", async () => {
      vi.useFakeTimers();
      motion();
      serve();
      const { rerender } = render(<TodayPage />);
      await wait(0);
      serve({ "/today": paid("midnight", { day: "2026-12-25" }) });
      say("bill_settled");
      await wait(300);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Friday 25 December");
      expect(flights()).toEqual([]);
      serve({ "/today": paid("elsewhere", { day: "2026-12-25" }) });
      venueValue.venue = { ...venueValue.venue, slug: "w" };
      rerender(<TodayPage />);
      await wait(300);
      expect(document.querySelector('[data-bill="elsewhere"]')).toBeTruthy();
      expect(flights()).toEqual([]);
    });
  });

  it("reloads by itself every 30 seconds", async () => {
    vi.useFakeTimers();
    serve();
    render(<TodayPage />);
    await wait(0);
    await wait(29_000);
    expect([count("/floor"), count("/reviews")]).toEqual([1, 1]);
    await wait(1_500);
    expect([count("/floor"), count("/reviews")]).toEqual([2, 2]);
  });
});
