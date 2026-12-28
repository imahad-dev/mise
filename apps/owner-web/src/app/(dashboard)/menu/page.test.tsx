// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { OwnerMenuItem } from "../../../lib/menu";
import MenuManagementPage from "./page";

// Stable objects: the page's loader depends on them, so fresh ones every render would loop.
const { venueValue, slugRef } = vi.hoisted(() => ({
  venueValue: { venue: { slug: "v", currency: "GBP", languages: ["en"] } },
  slugRef: { current: "v" },
}));
vi.mock("../../../lib/venue", () => ({
  useVenue: () => venueValue,
  useSlugRef: () => slugRef,
}));

beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
  venueValue.venue = { slug: "v", currency: "GBP", languages: ["en"] };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const item = (id: string, name: string, over: Partial<OwnerMenuItem> = {}): OwnerMenuItem => ({
  id, restaurant_id: "r", category: "Drinks", price: "3.00", unit_cost: "1.00", ingredients: [],
  allergens: [], allergen_verified: true, dietary_verified: true, is_vegetarian: true, is_vegan: false,
  is_gluten_free: true, available: true, held: false, is_pay_forward: false, choice_groups: [], serves_min: null, serves_max: null,
  spice_level: null, sizes: [], translations: [{ language: "en", name }], ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Reply = (url: string, init: RequestInit) => Response | Promise<Response>;
/** Open the page on these dishes; `change` answers every request that is not the list. */
async function open(items: OwnerMenuItem[], change: Reply = () => json({}, 500), list: () => Response | Promise<Response> = () => json(items)) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => (init ? change(url, init) : list()));
  vi.stubGlobal("fetch", fetchMock);
  render(<MenuManagementPage />);
  await screen.findByRole("table");
  return fetchMock;
}
// Every dish is in the page twice: a table row (wide) and a list row (phone). CSS shows one.
const row = (name: string) => within(screen.getByRole("table")).getByRole("rowheader", { name: new RegExp(name) }).closest("tr")!;
const edit = (name: string) => fireEvent.click(within(row(name)).getByRole("button", { name: `Edit, ${name}` }));
const sheet = () => within(screen.getByRole("dialog"));

describe("Menu page", () => {
  it("opens the choices editor per dish, but not for the pay-it-forward dish", async () => {
    await open([item("1", "Latte"), item("2", "Chai for a stranger", { is_pay_forward: true })]);
    edit("Latte");
    expect(sheet().getByRole("heading", { name: "Latte" })).toBeTruthy();
    expect(sheet().getByRole("heading", { name: "Choices" })).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    edit("Chai for a stranger");
    expect(sheet().getByRole("button", { name: "Save serves" })).toBeTruthy();
    expect(sheet().getByLabelText("Spice level")).toBeTruthy();
    expect(sheet().queryByRole("heading", { name: "Choices" })).toBeNull();
  });

  it("keeps a photo dish off the menu until the owner checks it", async () => {
    const photo = item("2", "Korma", { held: true, allergen_verified: false, dietary_verified: false });
    const checked = { ...photo, held: false, allergen_verified: true, dietary_verified: true };
    const fetchMock = await open([item("1", "Latte"), photo], () => json(checked));
    expect(within(row("Korma")).queryByRole("switch")).toBeNull();
    expect(row("Korma").textContent).toContain("Not until checked");
    fireEvent.click(screen.getByRole("button", { name: "Show it" }));
    expect(screen.queryByRole("rowheader", { name: /Latte/ })).toBeNull();
    edit("Korma");
    fireEvent.click(sheet().getByRole("button", { name: "Mark allergens and diet checked" }));
    await waitFor(() => expect(screen.queryByText(/hidden from guests/)).toBeNull());
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/api/restaurants/v/menu-items/2/verify");
  });

  it("prints prices in the venue's own currency", async () => {
    await open([item("1", "Latte")]);
    expect(row("Latte").textContent).toMatch(/£3\.00£1\.00£2\.00/);
    expect(document.body.textContent).not.toMatch(/€|Rs/);
  });

  it("puts the English name first when the API sends Urdu first, and prices a sized dish from its smallest", async () => {
    venueValue.venue = { slug: "v", currency: "PKR", languages: ["en"] };
    const size = (id: string, price: string, unit_cost: string) => ({ id, label: id, price, unit_cost, serves_min: null, serves_max: null });
    await open([item("1", "", {
      translations: [{ language: "ur", name: "چکن کڑاہی" }, { language: "en", name: "Chicken Karahi" }],
      sizes: [size("Half", "1100", "500"), size("Full", "2100", "950")],
    })]);
    expect(within(row("Chicken Karahi")).getByRole("rowheader").textContent).toBe("Chicken Karahiچکن کڑاہی");
    expect(screen.getAllByText("چکن کڑاہی")[0].getAttribute("lang")).toBe("ur");
    expect(row("Chicken Karahi").textContent!.replace(/\s/g, " ")).toContain("from Rs 1,100Rs 500Rs 600");
  });

  it("keeps 'none listed' apart from 'not checked'", async () => {
    await open([
      item("1", "Checked"),
      item("2", "Unchecked", { allergen_verified: false, dietary_verified: false }),
      item("3", "Listed", { allergens: ["milk", "tree_nuts"], dietary_verified: false }),
    ]);
    expect(row("Checked").textContent).toContain("None listed");
    expect(row("Checked").textContent).not.toMatch(/not checked/i);
    expect(within(row("Unchecked")).getByText("Not checked")).toBeTruthy();
    expect(row("Listed").textContent).toContain("Contains milk, tree nuts");
    expect(within(row("Listed")).getByText("Diet not checked")).toBeTruthy();
    expect(screen.getByText("3 dishes, 2 not checked for allergens or diet")).toBeTruthy();
    edit("Unchecked");
    expect(sheet().getByText("Allergens not checked")).toBeTruthy();
    expect(sheet().queryByText("Allergens checked")).toBeNull();
  });

  it("sells a dish out with the switch and shows the server's answer", async () => {
    // The answer also carries a price another tab changed.
    const fetchMock = await open([item("1", "Latte")], () => json(item("1", "Latte", { available: false, price: "4.00" })));
    const toggle = () => within(row("Latte")).getByRole("switch", { name: "Latte on the menu" });
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle());
    await waitFor(() => expect(toggle().getAttribute("aria-checked")).toBe("false"));
    expect(toggle().textContent).toBe("Sold out");
    expect(row("Latte").textContent).toContain("£4.00");
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect([url, init.method, init.body]).toEqual(["/api/restaurants/v/menu-items/1", "PATCH", '{"available":false}']);
  });

  it("marks a dish checked, and can do it again", async () => {
    const fetchMock = await open([item("1", "Latte", { allergen_verified: false, dietary_verified: false })], () => json(item("1", "Latte")));
    edit("Latte");
    fireEvent.click(sheet().getByRole("button", { name: "Mark allergens and diet checked" }));
    expect(await sheet().findByText("Allergens checked")).toBeTruthy();
    expect(sheet().getByText("Diet checked")).toBeTruthy();
    expect(row("Latte").textContent).not.toMatch(/not checked/i);
    fireEvent.click(sheet().getByRole("button", { name: "Mark checked again" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    for (const [url, init] of fetchMock.mock.calls.slice(1) as [string, RequestInit][]) {
      expect([url, init.method]).toEqual(["/api/restaurants/v/menu-items/1/verify", "POST"]);
    }
  });

  it("never marks a dish checked while the form shows allergens that aren't saved", async () => {
    const fetchMock = await open([item("1", "Latte", { allergen_verified: false })]);
    edit("Latte");
    fireEvent.click(sheet().getByLabelText("milk"));
    fireEvent.click(sheet().getByRole("button", { name: "Mark allergens and diet checked" }));
    expect(sheet().getByRole("alert").textContent).toContain("Save the dish first");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("adds a dish by hand and opens it for its check", async () => {
    const made = item("2", "Seekh Kebab", { held: true, allergen_verified: false, dietary_verified: false });
    const fetchMock = await open([item("1", "Latte")], () => json(made, 201));
    fireEvent.click(screen.getByRole("button", { name: "Add a dish" }));
    const form = within(screen.getByRole("dialog", { name: "Add a dish" }));
    for (const [label, value] of [["Name", "Seekh Kebab"], ["Section", "Grill"], ["Price", "12"], ["Cost", "4"]]) {
      fireEvent.change(form.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(form.getByRole("button", { name: "Add dish" }));
    const opened = within(await screen.findByRole("dialog", { name: "Seekh Kebab" }));
    expect(opened.getByRole("button", { name: "Mark allergens and diet checked" })).toBeTruthy();
    expect(row("Seekh Kebab").textContent).toContain("Not until checked");
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect([url, init.method]).toEqual(["/api/restaurants/v/menu-items", "POST"]);
    expect(JSON.parse(String(init.body))).toEqual({
      translations: [{ language: "en", name: "Seekh Kebab", description: "" }], category: "Grill", price: "12", unit_cost: "4",
    });
  });

  it("removes a dish only after a second tap, and says why when it can't", async () => {
    let status = 409;
    const fetchMock = await open([item("1", "Latte"), item("2", "Naan")], () => json({ detail: "2 chai are still waiting" }, status));
    edit("Latte");
    fireEvent.click(sheet().getByRole("button", { name: "Remove this dish" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(sheet().getByRole("button", { name: "Remove it" }));
    expect((await sheet().findByRole("alert")).textContent).toBe("2 chai are still waiting");
    expect(row("Latte")).toBeTruthy();
    status = 200;
    fireEvent.click(sheet().getByRole("button", { name: "Remove it" }));
    await waitFor(() => expect(screen.queryByRole("rowheader", { name: /Latte/ })).toBeNull());
    expect(row("Naan")).toBeTruthy();
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    expect([url, init.method]).toEqual(["/api/restaurants/v/menu-items/1", "DELETE"]);
  });

  it("says a failed check inside the open sheet and leaves the dish unchecked", async () => {
    await open([item("1", "Latte", { allergen_verified: false })]);
    edit("Latte");
    fireEvent.click(sheet().getByRole("button", { name: "Mark allergens and diet checked" }));
    expect((await sheet().findByRole("alert")).textContent).toContain("500");
    expect(sheet().getByText("Allergens not checked")).toBeTruthy();
  });

  it("keeps a half-typed edit in the sheet when another save and a reload land", async () => {
    let dish = item("1", "Latte");
    await open([dish], (url) => {
      if (url.endsWith("/choice-groups")) return json({}, 201);
      dish = item("1", "Latte", { spice_level: 2, serves_min: 9 });
      return json(dish);
    }, () => json([dish]));
    edit("Latte");
    fireEvent.change(sheet().getByLabelText("Dish serves from"), { target: { value: "3" } });
    fireEvent.change(sheet().getByLabelText("Spice level"), { target: { value: "2" } });
    fireEvent.change(sheet().getByLabelText("New group"), { target: { value: "Milk" } });
    fireEvent.click(sheet().getByRole("button", { name: "Add group" }));
    await waitFor(() => expect((sheet().getByLabelText("New group") as HTMLInputElement).value).toBe(""));
    expect((sheet().getByLabelText("Dish serves from") as HTMLInputElement).value).toBe("3");
    expect((sheet().getByLabelText("Spice level") as HTMLSelectElement).value).toBe("2");
    // Closed and opened again, the sheet has what the server saved.
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    edit("Latte");
    expect((sheet().getByLabelText("Dish serves from") as HTMLInputElement).value).toBe("9");
  });

  it("does not let a list that is older than an edit put the old dish back", async () => {
    let release!: () => void;
    let lists = 0;
    const old = item("1", "Latte");
    const soldOut = item("1", "Latte", { available: false });
    await open([old], (url) => json(url.endsWith("/choice-groups") ? {} : soldOut), () => {
      lists += 1;
      // The second list was read before the dish sold out and arrives after.
      if (lists === 2) return new Promise<Response>((r) => { release = () => r(json([old])); });
      return json([lists === 1 ? old : soldOut]);
    });
    edit("Latte");
    fireEvent.change(sheet().getByLabelText("New group"), { target: { value: "Milk" } });
    fireEvent.click(sheet().getByRole("button", { name: "Add group" }));
    await waitFor(() => expect(lists).toBe(2));
    fireEvent.click(within(row("Latte")).getByRole("switch"));
    await waitFor(() => expect(row("Latte").textContent).toContain("Sold out"));
    release();
    await waitFor(() => expect(lists).toBe(3));
    expect(row("Latte").textContent).toContain("Sold out");
  });

  it("filters the list and offers a way back when nothing matches", async () => {
    await open([item("1", "Latte"), item("2", "Naan", { category: "Bread", available: false })]);
    fireEvent.change(screen.getByLabelText("Section"), { target: { value: "Bread" } });
    expect(within(screen.getByRole("table")).queryByText("Latte")).toBeNull();
    expect(row("Naan")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search dishes"), { target: { value: "latte" } });
    expect(screen.getByText(/No dishes match/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear the filters" }));
    expect(row("Latte")).toBeTruthy();
    expect(row("Naan")).toBeTruthy();
  });

  it("says when the menu can't load, and never as an empty menu", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    render(<MenuManagementPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("500");
    expect(document.body.textContent).not.toMatch(/0 dishes|No dishes/);
  });
});
