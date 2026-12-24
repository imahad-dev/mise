// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import WhatIfPage from "./page";

const { venueValue } = vi.hoisted(() => ({ venueValue: { venue: { slug: "v", currency: "PKR" } } }));
vi.mock("../../../lib/venue", () => ({ useVenue: () => venueValue, useSlugRef: (slug: string) => ({ current: slug }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const answer = (over: object = {}) => ({
  scenario: "price_change", currency: "PKR", item: "Karahi", window_start: "2026-11-27", window_end: "2026-12-24",
  data_sources: { live: 12, simulated: 0 },
  baseline: { revenue: 100000, margin: 60000 }, result: { revenue: 100800, margin: 62000 }, delta: { revenue: 800, margin: 2000 },
  assumptions: ["Sales of your other dishes stay the same."], explanation: "You may keep more.", explanation_source: "template",
  ...over,
});

let sent: unknown[] = [];
const open = async (reply: () => Response | Promise<Response> = () => Response.json(answer()), pricing = "added", dishes = true) => {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/settings")) return Response.json({ tax_rule: { pricing } });
    if (url.endsWith("/menu-items")) return Response.json(dishes ? [{ id: "k", translations: [{ language: "ur", name: "کڑاہی" }, { language: "en", name: "Karahi" }] }] : []);
    expect(url).toBe("/api/restaurants/v/ai/simulate");
    sent.push(JSON.parse(String(init?.body)));
    return reply();
  }));
  render(<WhatIfPage />);
  if (dishes) await screen.findByRole("option", { name: "Karahi" });
};
const calculate = () => fireEvent.click(screen.getByRole("button", { name: "Calculate" }));

describe("What-if page", () => {
  it("asks the same questions with the same defaults", async () => {
    await open();
    calculate();
    await screen.findByText(/The difference/);
    fireEvent.click(screen.getByLabelText("Promotion"));
    calculate();
    await screen.findByText(/The difference/);
    fireEvent.change(screen.getByLabelText("How strongly guests react to price (optional)"), { target: { value: "-1.5" } });
    calculate();
    await screen.findByText(/The difference/);
    fireEvent.click(screen.getByLabelText("Busier than usual"));
    expect(screen.queryByText("More options")).toBeNull();
    calculate();
    await screen.findByText(/The difference/);
    expect(sent).toEqual([
      { scenario: "price_change", item_id: "k", change_pct: 5 },
      { scenario: "promotion", item_id: "k", discount_pct: 20 },
      { scenario: "promotion", item_id: "k", discount_pct: 20, elasticity: -1.5 },
      { scenario: "demand_surge", multiplier: 1.3 },
    ]);
  });

  it("shows an estimate in plain words", async () => {
    await open();
    calculate();
    const table = await screen.findByRole("table", { name: "Estimated result for a week" });
    expect(within(table).getAllByRole("row").map((r) => [...r.children].map((c) => c.textContent!.replace(/\s+/g, " ")))).toEqual([
      ["", "A normal week", "With this change, estimated", "The difference, estimated"],
      ["Revenue", "Rs 100,000", "Rs 100,800", "+Rs 800"],
      ["What you keep after ingredients", "Rs 60,000", "Rs 62,000", "+Rs 2,000"],
    ]);
    expect(within(table).getByText("+Rs 2,000").className).toContain("text-good");
    expect(screen.getByRole("heading", { name: "What this assumes" })).toBeTruthy();
    expect(screen.getByText("Standard wording, no AI")).toBeTruthy();
    expect(screen.queryByText(/Simulated data/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/margin|elastic|baseline|scenario|surge|multiplier|deterministic/i);
  });

  it("states a loss without alarm, and that the orders are demo orders", async () => {
    await open(() => Response.json(answer({ delta: { revenue: -500, margin: -900 }, data_sources: { live: 12, simulated: 900 } })), "included");
    calculate();
    const loss = await screen.findByText("-Rs 900");
    expect(loss.className).not.toMatch(/danger|good/);
    expect(screen.getByText("Simulated data: 900 of 912 orders from 27 Nov to 24 Dec are demo orders, not real sales.")).toBeTruthy();
    expect(screen.getByText("What you keep after ingredients (excl. VAT)")).toBeTruthy();
    expect(screen.getByText(/exclude VAT/).textContent).toContain("Your menu prices include it");
  });

  it("opens More options when the number in it is refused", async () => {
    await open();
    const strength = screen.getByLabelText("How strongly guests react to price (optional)");
    expect(strength.getAttribute("placeholder")).toBe("-0.8 (default)");
    const more = strength.closest("details")!;
    expect(more.open).toBe(false);
    fireEvent.invalid(strength); // a closed one would block Calculate without a word
    expect(more.open).toBe(true);
  });

  it("says what went wrong in words", async () => {
    await open(() => Response.json({ detail: "This dish has no recent sales to work from. Choose another one." }, { status: 422 }));
    calculate();
    expect((await screen.findByRole("alert")).textContent).toBe("This dish has no recent sales to work from. Choose another one.");
    cleanup();
    await open(() => Response.json({ detail: [{ msg: "x" }] }, { status: 500 }));
    calculate();
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't work this out (500). Try again.");
    cleanup();
    await open(() => Promise.reject(new TypeError("Failed to fetch")));
    calculate();
    expect((await screen.findByRole("alert")).textContent).toBe("Network error. Try again.");
  });

  it("does not leave the dish list blank when there is none", async () => {
    await open(undefined, "added", false);
    expect(await screen.findByRole("option", { name: "No dishes to choose from" })).toBeTruthy();
  });
});
