// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import SalesPage from "./page";

const { venueValue } = vi.hoisted(() => ({ venueValue: { venue: { slug: "v", currency: "GBP", role: "owner" } } }));
vi.mock("../../../lib/venue", () => ({ useVenue: () => venueValue }));
vi.mock("../../../components/ServiceReportCard", () => ({
  ServiceReportCard: () => <h2>Service report</h2>,
  SummarySourceChip: ({ source }: { source: string }) => <span>source: {source}</span>,
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  venueValue.venue = { slug: "v", currency: "GBP", role: "owner" };
});

const brief = (over: object = {}) => ({
  date: "2026-11-06", currency: "GBP", window_start: "2026-10-09", window_end: "2026-11-05",
  data_sources: { live: 10, simulated: 0 },
  kpis: { orders: 10, revenue: 100, aov: 10, contribution_margin: 60, margin_pct: 60 },
  menu_engineering: [
    { item_id: "n", option_id: null, name: "Naan", units: 40, weekly_units: 10, revenue: 80, unit_margin: 1.5, contribution: 60, menu_class: "star" },
  ],
  thresholds: { median_units: 40, median_unit_margin: 1.5 },
  payment_mix: {
    bills: { standard: 6, digital: 4 }, revenue_share: { standard: 0.6, digital: 0.4 }, digital_revenue_pct: 40,
    tax_by_rate: [{ rate: "0.16", tax: "12.00" }], digital_tax_saving: "3.00",
  },
  prices_include_tax: false, tax_split_by_method: false,
  service_charge_collected: "0", pay_forward: { bought: 3, given: 2 },
  extras: { attach_rate_pct: 40, sales: 12.5, top: [] },
  forecast: {
    method: "hgb", model_name: "HistGradientBoostingRegressor", history_days: 56, low_confidence: false,
    backtest: [{ method: "hgb", wape: 0.12, mae: 1, n_points: 9 }, { method: "seasonal_naive", wape: 0.2, mae: 1, n_points: 9 }],
    points: [
      { date: "2026-11-06", item_id: "n", name: "Naan", daypart: "dinner", forecast: 3.5, lo: 0, hi: 7 },
      { date: "2026-11-06", item_id: "n", name: "Naan", daypart: "lunch", forecast: 2.4, lo: 1, hi: 5 },
    ],
  },
  actions: [
    { rank: 1, type: "promote_puzzle", item_id: "n", option_id: null, item: "Naan", title: "Promote Naan", formula: "0.2 x weekly_units x unit_margin",
      evidence: { weekly_units: 10, unit_margin: 1.5, median_units: 40 }, estimated_impact_per_week: 3 },
  ],
  summary: "Fine.", summary_source: "template", ...over,
});
const today = (over: object = {}) => ({
  day: "2026-11-06", weekday: "Friday", server_time: "2026-11-06T20:20:00Z", timezone: "Europe/London", paid_total: "120.00",
  bills: [{ id: "b", label: "T1", amount: "120.00", settled_at: "2026-11-06T19:00:00Z" }],
  hourly: Array.from({ length: 21 }, (_, h) => (h < 19 ? "0.00" : "120.00")),
  usual: { days: 4, by_now: "100.00", full_day: "150.00", hourly: Array.from({ length: 24 }, (_, h) => (h < 19 ? "0.00" : h < 22 ? "100.00" : "150.00")) },
  includes_simulated: false, prices_include_tax: false, ...over,
});

const asked: string[] = [];
const down = () => new Response(JSON.stringify({ detail: "no" }), { status: 500 });
/** A function answers each request anew; a promise is a slow one. */
function serve({ month = brief(), day = today(), demo = false, simulate = {} }: { month?: unknown; day?: unknown; demo?: boolean; simulate?: unknown } = {}) {
  asked.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    asked.push(url);
    let body = url.endsWith("/ai/brief") ? month : url.endsWith("/today") ? day : url.endsWith("/simulate-orders") ? simulate : { demo_mode: demo };
    if (typeof body === "function") body = body();
    if (body instanceof Promise) return body;
    return body instanceof Response ? body.clone() : new Response(JSON.stringify(body));
  }));
}
const openMonth = () => fireEvent.click(screen.getByRole("tab", { name: "Last 28 days" }));
const count = (end: string) => asked.filter((u) => u.endsWith(end)).length;

describe("Sales, today", () => {
  it("shows the money, the line against a usual day, suggestions and best sellers", async () => {
    serve();
    render(<SalesPage />);
    expect(await screen.findByText("£20.00 ahead of a usual Friday")).toBeTruthy();
    expect(screen.getByRole("img", { name: "£120.00 paid so far today. A usual Friday has £100.00 by now and £150.00 by closing." })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Put Naan where guests see it first" })).toBeTruthy();
    expect(screen.getByText("+£3.00")).toBeTruthy();
    expect(screen.getByText("a week, estimated")).toBeTruthy();
    expect(screen.getByText("How this was worked out").closest("details")!.open).toBe(false);
    const sold = within(screen.getByRole("table", { name: "Sold most, last 28 days" }));
    expect(sold.getByRole("row", { name: "Naan 10 £1.50" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Service report" })).toBeTruthy();
  });

  it("still shows the suggestions when today's sales fail", async () => {
    serve({ day: down });
    render(<SalesPage />);
    expect(await screen.findByText("Couldn't load today's sales. Trying again.")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Ways to earn more" })).toBeTruthy();
    expect(await screen.findByText("+£3.00")).toBeTruthy();
  });

  it("still shows today's sales when the report fails, and tries again when asked", async () => {
    let up = false;
    serve({ month: () => (up ? brief() : down()) });
    render(<SalesPage />);
    expect(await screen.findByText("£20.00 ahead of a usual Friday")).toBeTruthy();
    expect(await screen.findByText(/Couldn't load the last 28 days/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Service report" })).toBeTruthy();
    up = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("+£3.00")).toBeTruthy();
  });

  it("shows today's sales while the report is still being worked out", async () => {
    serve({ month: new Promise(() => {}) });
    render(<SalesPage />);
    expect(await screen.findByText("£20.00 ahead of a usual Friday")).toBeTruthy();
    expect(screen.getByText("Working out the last 28 days…")).toBeTruthy();
  });

  it("asks for today's sales every minute, and says so when they stop", async () => {
    vi.useFakeTimers();
    let up = true;
    serve({ day: () => (up ? today() : down()) });
    render(<SalesPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(count("/today")).toBe(1);
    up = false;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(count("/today")).toBe(2);
    expect(count("/ai/brief")).toBe(1);
    expect(screen.getByText("Not updating. Last updated 8:20 pm")).toBeTruthy();
    expect(screen.getByText("£20.00 ahead of a usual Friday")).toBeTruthy();
    up = true;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.queryByText(/Not updating/)).toBeNull();
  });

  it("says when nothing is paid, and when there is no usual day", async () => {
    serve({ day: today({ paid_total: "0.00", bills: [], hourly: Array(21).fill("0.00"), usual: null }) });
    render(<SalesPage />);
    expect(await screen.findByText("No bills paid yet today")).toBeTruthy();
    expect(screen.getByText("Not enough past Fridays to compare yet")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("Sales, last 28 days", () => {
  it("keeps every figure of the report, in plain words", async () => {
    serve({ month: brief({ service_charge_collected: "9.00", tax_split_by_method: true }) });
    render(<SalesPage />);
    openMonth();
    expect(await screen.findByText("Fine.")).toBeTruthy();
    for (const text of ["£100.00", "10 orders", "Average order value", "What you keep after ingredients", "60% of revenue", "£9.00", "source: template", "40.0%", "4 of 10 bills", "£3.00", "16.0%", "£12.00"]) {
      expect(screen.getAllByText(text).length, text).toBeGreaterThan(0);
    }
    expect(screen.getByText(/by when they were ordered, 9 Oct to 5 Nov\./)).toBeTruthy();
    expect(screen.getByText("Shared chai this week: 3 bought, 2 given")).toBeTruthy();
    expect(screen.getByText(/Tested on past weeks: off by about 12%\. Repeating the week before was off by about 20%\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/WAPE|contribution margin|plowhorse|puzzle|backtest|formula|gradient|naive/i);
  });

  it("lists every dish of the menu chart, so no figure needs a pointer", async () => {
    serve();
    render(<SalesPage />);
    openMonth();
    const group = within(await screen.findByRole("table", { name: "Sells well, earns well" }));
    expect(group.getByRole("row", { name: "Naan 40 £80.00 £1.50" })).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Sells little, earns little" })).toBeNull();
  });

  it("switches the forecast between daytime and evening", async () => {
    serve();
    render(<SalesPage />);
    openMonth();
    expect(await screen.findByText("3.5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Daytime" }));
    expect(screen.getByText("2.4")).toBeTruthy();
    expect(screen.queryByText("3.5")).toBeNull();
  });

  it("says when figures leave VAT out", async () => {
    serve({ month: brief({ prices_include_tax: true }), day: today({ prices_include_tax: true }) });
    render(<SalesPage />);
    expect(await screen.findByText("a week, estimated (excl. VAT)")).toBeTruthy();
    expect(screen.getByText(/Money paid today, incl\. VAT, before any service charge\./)).toBeTruthy();
    openMonth();
    for (const label of ["Revenue", "Average order value", "What you keep after ingredients"]) expect(screen.getByText(`${label} (excl. VAT)`)).toBeTruthy();
  });

  it("generates demo data in demo mode only, then loads everything again", async () => {
    serve({ demo: true });
    render(<SalesPage />);
    openMonth();
    fireEvent.click(await screen.findByRole("button", { name: "Generate demo data" }));
    await vi.waitFor(() => expect(count("/ai/brief")).toBe(2));
    expect(count("/today")).toBe(2);
    cleanup();
    serve({ demo: true, simulate: new Response(JSON.stringify({ detail: "Too many runs. Try again later." }), { status: 429 }) });
    render(<SalesPage />);
    openMonth();
    fireEvent.click(await screen.findByRole("button", { name: "Generate demo data" }));
    expect(await screen.findByText("Couldn't generate demo data. Too many runs. Try again later.")).toBeTruthy();
    cleanup();
    serve();
    render(<SalesPage />);
    openMonth();
    await screen.findByText("Fine.");
    expect(screen.queryByRole("button", { name: "Generate demo data" })).toBeNull();
  });
});

describe("Sales, on both tabs", () => {
  it("shows the simulated data notice", async () => {
    serve({ month: brief({ data_sources: { live: 10, simulated: 30 } }) });
    render(<SalesPage />);
    expect(await screen.findByText(/Simulated data: 30 of 40 orders/)).toBeTruthy();
    openMonth();
    expect(screen.getByText(/Simulated data: 30 of 40 orders/)).toBeTruthy();
  });

  it("shows the notice from today's bills alone when the report fails", async () => {
    serve({ month: down, day: today({ includes_simulated: true }) });
    render(<SalesPage />);
    expect(await screen.findByText(/Simulated data: some of the bills/)).toBeTruthy();
    openMonth();
    expect(screen.getByText(/Simulated data: some of the bills/)).toBeTruthy();
  });

  it("tells staff plainly, and asks for no figures", async () => {
    venueValue.venue.role = "staff";
    serve();
    render(<SalesPage />);
    expect(await screen.findByText("Only owners can see sales.")).toBeTruthy();
    expect(asked.filter((u) => u.includes("/restaurants/"))).toEqual([]);
    expect(screen.queryByRole("tab")).toBeNull();
  });
});

describe("Extras tile", () => {
  it("shows extras sales, how often they are added and the top ones", async () => {
    serve({ month: brief({ extras: { attach_rate_pct: 40, sales: 12.5, top: [{ label: "Extra milk", count: 7 }] } }) });
    render(<SalesPage />);
    openMonth();
    expect(await screen.findByText("Extras sales")).toBeTruthy();
    expect(screen.getByText(/Added to 40% of lines\. Top: Extra milk \(7\)/)).toBeTruthy();
  });

  it("hides the tile when nothing was added", async () => {
    serve();
    render(<SalesPage />);
    openMonth();
    expect(await screen.findByText("Fine.")).toBeTruthy();
    expect(screen.queryByText("Extras sales")).toBeNull();
  });
});
