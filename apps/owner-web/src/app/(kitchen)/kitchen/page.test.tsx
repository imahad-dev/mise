// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import KitchenPage from "./page";
import { clock } from "../../../lib/today";

const { router, venueValue } = vi.hoisted(() => ({
  router: { push: vi.fn() },
  venueValue: { venue: { slug: "v" } as { slug: string } | null, loading: false, error: null as string | null, retry: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../../../lib/venue", () => ({ useVenue: () => venueValue }));

/** The page runs on the real useSse; this is its stream. */
class Stream {
  static last: Stream;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onerror?: () => void;
  constructor(public url: string) { Stream.last = this; }
  close() {}
}
const NOW = Date.parse("2026-12-24T16:20:00Z");
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

const item = (id: string, over: object = {}) => ({
  id, menu_item_id: id, kitchen_name: id, option_label: null, choices: [], quantity: 1, notes: null,
  allergens: [], allergen_verified: true, conflict_with_order_allergens: false, matched_allergens: [], ...over,
});
const order = (id: string, over: object = {}) => ({
  id, restaurant_id: "r", table_id: id, table_label: id, status: "placed", allergens_to_avoid: [], dietary_preferences: [],
  allergen_conflict_acknowledged: false, placed_at: ago(180), bumped_at: null, items: [item("Naan")], pickup_label: null, pay_forward: false, ...over,
});

let orders: object[] = [];
/** Replaces the answer to one request path. */
let answers: Record<string, () => Response> = {};
const asked: string[] = [];
const play = vi.fn(async () => {});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const say = (event: string) => act(() => Stream.last.onmessage?.({ data: JSON.stringify({ event }) }));
const loads = () => asked.filter((a) => a === "GET /orders").length;
const show = async () => { render(<KitchenPage />); await wait(0); };
const ticket = (name: string) => screen.getByRole("heading", { level: 2, name }).closest("article")!;
/** `b` comes after `a` on the page. */
const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  orders = [];
  answers = {};
  asked.length = 0;
  venueValue.venue = { slug: "v" };
  venueValue.loading = false;
  venueValue.error = null;
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("Audio", class { play = play; });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = `${init?.method ?? "GET"} ${url.replace("/api/restaurants/v/kitchen", "")}`;
    asked.push(path);
    return answers[path]?.() ?? new Response(JSON.stringify({ orders }), { headers: { date: new Date().toUTCString() } });
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("Kitchen allergies", () => {
  const raita = item("Raita", { conflict_with_order_allergens: true, matched_allergens: ["milk", "tree_nuts"] });
  it("names every guest allergy above the dishes", async () => {
    orders = [order("F1", { allergens_to_avoid: ["milk", "tree_nuts", "sesame"], items: [item("Naan"), raita] }), order("T2")];
    await show();
    const line = within(ticket("Table F1")).getByText("Guest allergies: milk, tree nuts, sesame");
    expect(follows(line, within(ticket("Table F1")).getByText("Naan"))).toBe(true);
    expect(within(ticket("Table T2")).queryByText(/allerg/i)).toBeNull();
  });
  it("names them although no dish conflicts", async () => {
    orders = [order("F1", { allergens_to_avoid: ["fish"] })];
    await show();
    expect(screen.getByText("Guest allergies: fish")).toBeTruthy();
    expect(screen.queryByText(/Allergy warning/)).toBeNull();
  });
  it("warns on the dish that conflicts, and on no other", async () => {
    orders = [order("F1", { allergens_to_avoid: ["milk", "tree_nuts"], items: [item("Naan"), raita, item("Roti")] })];
    await show();
    const [naan, dish, roti] = within(ticket("Table F1")).getAllByRole("listitem");
    expect(within(dish).getByText("Raita")).toBeTruthy();
    expect(within(dish).getByText("Allergy warning: contains milk, tree nuts")).toBeTruthy();
    expect(naan.textContent + roti.textContent!).not.toMatch(/allerg/i);
  });
  it("says which dishes nobody has checked, when the guest named an allergy", async () => {
    const unchecked = { allergen_verified: false };
    orders = [
      order("F1", { allergens_to_avoid: ["milk", "tree_nuts"], items: [
        item("Naan"), item("Korma", unchecked),
        item("Kheer", { ...unchecked, conflict_with_order_allergens: true, matched_allergens: ["milk"] }),
        item("Kulfi", { ...unchecked, conflict_with_order_allergens: true, matched_allergens: ["milk", "tree_nuts"] }),
      ] }),
      order("T2", { items: [item("Korma", unchecked)] }),
    ];
    await show();
    const [naan, korma, kheer, kulfi] = within(ticket("Table F1")).getAllByRole("listitem");
    expect(naan.textContent).not.toMatch(/allerg/i);
    expect(within(korma).getByText("Allergens not checked: may contain milk, tree nuts")).toBeTruthy();
    // Known to contain milk; nobody has checked it for nuts.
    expect(within(kheer).getByText("Allergy warning: contains milk")).toBeTruthy();
    expect(within(kheer).getByText("Allergens not checked: may contain tree nuts")).toBeTruthy();
    expect(within(kulfi).getByText("Allergy warning: contains milk, tree nuts")).toBeTruthy();
    expect(within(kulfi).queryByText(/not checked/)).toBeNull();
    expect(ticket("Table T2").textContent).not.toMatch(/allerg/i);
  });
});

describe("Kitchen tickets", () => {
  it("shows quantity, dish, size, choices, notes and when it was placed", async () => {
    orders = [order("T1", { items: [
      item("Chicken Karahi", { quantity: 12, option_label: "1 kg", notes: "Cut for a child", choices: [
        { choice_id: "a", group: "Heat", kind: "pick", label: "Medium", price_delta: "0" },
        { choice_id: "b", group: "Extras", kind: "add", label: "Extra ginger", price_delta: "50" },
        { choice_id: "c", group: "Leave out", kind: "leave_out", label: "Onions", price_delta: "0" },
      ] }),
      item("Naan"),
    ] })];
    await show();
    const t = within(ticket("Table T1"));
    const dish = within(t.getByText(/^Chicken Karahi/).closest("li")!);
    expect(dish.getByText("12")).toBeTruthy();
    expect(dish.getByText((_, el) => el?.tagName === "P" && el.textContent === "Chicken Karahi — 1\u00a0kg")).toBeTruthy();
    for (const words of ["Heat: Medium", "Extra ginger", "NO Onions", "Note: Cut for a child"]) expect(dish.getByText(words)).toBeTruthy();
    expect(t.getByText("Naan").closest("li")!.textContent).toBe("1Naan");
    expect(t.getByText("3 min")).toBeTruthy();
    expect(t.getByText(new Date(NOW - 180_000).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true }))).toBeTruthy();
  });
  it("names tables, pickups, shared chai and takeaway", async () => {
    orders = [
      order("T1"), order("a", { table_label: null, pickup_label: "K-042" }),
      order("b", { table_label: null, pay_forward: true }), order("c", { table_label: null }),
    ];
    await show();
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.getAttribute("aria-label"))).toEqual(["Table T1", "Pickup K-042", "Pay-it-forward · Chai", "Takeaway"]);
    expect(headings.map((h) => h.textContent)).toEqual(["T1", "K-042", "Shared chai", "Takeaway"]);
    expect(screen.getByText("4 orders")).toBeTruthy();
  });
  it("turns amber at 10 minutes and red at 20, without a reload", async () => {
    orders = [order("T1", { placed_at: ago(9 * 60 + 55) }), order("T2", { placed_at: ago(19 * 60 + 55) })];
    await show();
    const band = (name: string) => ticket(name).querySelector("header")!;
    expect(band("Table T1").className).toContain("bg-busy");
    expect(band("Table T1").textContent).toContain("9 min");
    expect(band("Table T2").className).toContain("bg-soon");
    await wait(6_000);
    expect(loads()).toBe(1);
    expect(band("Table T1").className).toContain("bg-soon");
    expect(band("Table T1").textContent).toContain("10 min");
    expect(band("Table T2").className).toContain("bg-now");
    expect(band("Table T2").textContent).toContain("20 min");
  });
  it("counts minutes on the server's clock, not the screen's", async () => {
    orders = [order("T1", { placed_at: ago(12 * 60) })];
    vi.setSystemTime(NOW - 3_600_000);
    answers["GET /orders"] = () => new Response(JSON.stringify({ orders }), { headers: { date: new Date(NOW).toUTCString() } });
    await show();
    expect(screen.getByText("12 min")).toBeTruthy();
  });
  it("tells the restaurant's time, as Today does, wherever the screen is", async () => {
    orders = [order("T1")];
    for (const timezone of ["Asia/Dubai", "Asia/Karachi"]) {
      answers["GET /orders"] = () => new Response(JSON.stringify({ orders, timezone }), { headers: { date: new Date(NOW).toUTCString() } });
      await show();
      expect(document.querySelector("header")!.textContent).toContain(clock(NOW, timezone));
      expect(ticket("Table T1").textContent).toContain(clock(NOW - 180_000, timezone));
      cleanup();
    }
  });
});

describe("Kitchen actions", () => {
  it("marks that order ready, and says when it could not", async () => {
    orders = [order("T1"), order("T2")];
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Ready, T2" }));
    await wait(0);
    expect(asked.filter((a) => a.startsWith("POST"))).toEqual(["POST /orders/T2/bump"]);
    expect(loads()).toBe(2);
    answers["POST /orders/T1/bump"] = () => new Response("{}", { status: 500 });
    fireEvent.click(screen.getByRole("button", { name: "Ready, T1" }));
    await wait(0);
    expect(screen.getByRole("alert").textContent).toContain("Couldn't mark it ready. Try again.");
    expect(ticket("Table T1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("brings the last ready order back for 60 seconds", async () => {
    orders = [order("T1"), order("T2", { status: "bumped", bumped_at: ago(0) })];
    await show();
    expect(screen.queryByRole("heading", { name: "Table T2" })).toBeNull();
    expect(screen.getByRole("button", { name: "Bring back T2 (60 s)" })).toBeTruthy();
    await wait(18_000);
    fireEvent.click(screen.getByRole("button", { name: "Bring back T2 (42 s)" }));
    await wait(0);
    expect(asked).toContain("POST /orders/T2/recall");
    await wait(41_000);
    expect(screen.getByRole("button", { name: "Bring back T2 (1 s)" })).toBeTruthy();
    await wait(1_000);
    expect(screen.queryByRole("button", { name: /Bring back/ })).toBeNull();
  });
  it("says when it is too late to bring back, and when it failed", async () => {
    orders = [order("K", { table_label: null, pickup_label: "K-042", status: "bumped", bumped_at: ago(5) })];
    answers["POST /orders/K/recall"] = () => new Response("{}", { status: 409 });
    await show();
    fireEvent.click(screen.getByRole("button", { name: /^Bring back K-042/ }));
    await wait(0);
    expect(screen.getByRole("alert").textContent).toContain("Too late to bring it back: only within 60 seconds.");
    answers["POST /orders/K/recall"] = () => { throw new TypeError("Failed to fetch"); };
    fireEvent.click(screen.getByRole("button", { name: /^Bring back K-042/ }));
    await wait(0);
    expect(screen.getByRole("alert").textContent).toContain("Couldn't bring it back. Try again.");
  });
  it("sounds only once turned on, and only for new orders", async () => {
    orders = [order("T1")];
    await show();
    orders = [...orders, order("T2")];
    say("order_placed");
    await wait(250);
    expect(ticket("Table T2")).toBeTruthy();
    expect(play).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "Turn on sound" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Sound is on" }).getAttribute("aria-pressed")).toBe("true");
    expect(play).toHaveBeenCalledTimes(1); // once, so the cook hears that it works
    await wait(15_000);
    expect(play).toHaveBeenCalledTimes(1);
    orders = [...orders, order("T3")];
    say("order_placed");
    await wait(250);
    expect(play).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Sound is on" }));
    orders = [...orders, order("T4")];
    say("order_placed");
    await wait(250);
    expect(play).toHaveBeenCalledTimes(2);
  });
});

describe("Kitchen screen", () => {
  it("finds a lost order within 15 seconds", async () => {
    await show();
    orders = [order("T1")];
    await wait(14_000);
    expect(screen.queryByRole("heading", { name: "Table T1" })).toBeNull();
    await wait(1_000);
    expect(ticket("Table T1")).toBeTruthy();
  });
  it("says when it is not live, keeps the tickets, and stops saying so", async () => {
    orders = [order("T1")];
    await show();
    expect(screen.queryByTestId("kitchen-connection-lost-banner")).toBeNull();
    act(() => Stream.last.onerror?.());
    await wait(0);
    expect(screen.getByTestId("kitchen-connection-lost-banner").textContent).toBe("Not updating live. Checking every few seconds.");
    expect(ticket("Table T1")).toBeTruthy();
    act(() => Stream.last.onopen?.());
    expect(screen.queryByTestId("kitchen-connection-lost-banner")).toBeNull();
  });
  it("says so when loads stop coming while the stream still looks open", async () => {
    orders = [order("T1")];
    await show();
    answers["GET /orders"] = () => new Response("{}", { status: 500 });
    await wait(40_000);
    expect(screen.queryByTestId("kitchen-connection-lost-banner")).toBeNull();
    await wait(10_000);
    expect(screen.getByTestId("kitchen-connection-lost-banner").textContent).toMatch(/^Not updating\. Last updated \d+:\d\d [ap]m$/);
    expect(ticket("Table T1")).toBeTruthy();
    delete answers["GET /orders"];
    await wait(15_000);
    expect(screen.queryByTestId("kitchen-connection-lost-banner")).toBeNull();
  });
  it("is empty only once it knows there is nothing to cook", async () => {
    answers["GET /orders"] = () => new Response("{}", { status: 500 });
    await show();
    expect(screen.getByText("Couldn't load the orders. Trying again.")).toBeTruthy();
    expect(screen.queryByText(/Nothing to cook|0 orders/)).toBeNull();
    answers = {};
    say("heartbeat");
    await wait(250);
    expect(screen.getByText("Nothing to cook. New orders appear here.")).toBeTruthy();
    expect(screen.getByText("0 orders")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Leave kitchen" }).getAttribute("href")).toBe("/");
  });
  it("goes to sign-in when signed out", async () => {
    answers["GET /orders"] = () => new Response("{}", { status: 401 });
    await show();
    expect(router.push).toHaveBeenCalledWith("/login");
  });
  it("says what is wrong before there is a venue", async () => {
    Object.assign(venueValue, { venue: null, loading: true });
    const { rerender } = render(<KitchenPage />);
    expect(screen.getByText("Loading the kitchen…")).toBeTruthy();
    Object.assign(venueValue, { loading: false, error: "failed" });
    rerender(<KitchenPage />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(venueValue.retry).toHaveBeenCalled();
    venueValue.error = "no_venues";
    rerender(<KitchenPage />);
    expect(screen.getByText("This account is not linked to a restaurant yet.")).toBeTruthy();
  });
});
