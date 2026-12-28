import { describe, expect, it } from "vitest";
import { dishNames, dishPrice, matches, missingCheck, type OwnerMenuItem } from "./menu";

const item = (over: Partial<OwnerMenuItem>): OwnerMenuItem =>
  ({ id: "1", category: "Karahi", price: "1100", unit_cost: "500", sizes: [], available: true, held: false, allergen_verified: true, dietary_verified: true,
     translations: [{ language: "en", name: "Chicken Karahi" }], ...over }) as OwnerMenuItem;

describe("menu rows", () => {
  it("puts the English name first whatever order the API sends", () => {
    const t = [{ language: "ur", name: "چکن کڑاہی" }, { language: "en", name: "Chicken Karahi" }];
    expect(dishNames(item({ translations: t }))).toEqual({ main: "Chicken Karahi", local: { language: "ur", name: "چکن کڑاہی" } });
    expect(dishNames(item({ translations: [t[0]] }))).toEqual({ main: "چکن کڑاہی", local: null });
    expect(dishNames(item({ translations: [] }))).toEqual({ main: "Unnamed dish", local: null });
  });
  it("prices a dish with sizes from its cheapest size", () => {
    expect(dishPrice(item({}))).toEqual({ from: false, price: 1100, cost: 500, keep: 600 });
    const sizes = [{ price: "2100", unit_cost: "900" }, { price: "1100", unit_cost: "480" }] as OwnerMenuItem["sizes"];
    expect(dishPrice(item({ sizes }))).toEqual({ from: true, price: 1100, cost: 480, keep: 620 });
  });
  it("finds a dish by either name and filters by status", () => {
    const both = item({ translations: [{ language: "en", name: "Naan" }, { language: "ur", name: "نان" }] });
    expect(matches(both, { text: " naa ", section: "", status: "" })).toBe(true);
    expect(matches(both, { text: "نان", section: "", status: "" })).toBe(true);
    expect(matches(both, { text: "", section: "BBQ", status: "" })).toBe(false);
    expect(matches(item({ available: false }), { text: "", section: "", status: "sold_out" })).toBe(true);
    expect(matches(item({ held: true }), { text: "", section: "", status: "on_menu" })).toBe(false);
    expect(matches(item({ held: true }), { text: "", section: "", status: "held" })).toBe(true);
    expect(matches(item({ allergen_verified: false }), { text: "", section: "", status: "unchecked" })).toBe(true);
    expect(matches(item({ dietary_verified: false }), { text: "", section: "", status: "unchecked" })).toBe(true);
    expect(matches(item({}), { text: "", section: "", status: "unchecked" })).toBe(false);
  });
  it("says exactly which check is missing", () => {
    expect(missingCheck(item({}))).toBeNull();
    expect(missingCheck(item({ allergen_verified: false, dietary_verified: false }))).toBe("Not checked");
    expect(missingCheck(item({ allergen_verified: false }))).toBe("Not checked");
    expect(missingCheck(item({ dietary_verified: false }))).toBe("Diet not checked");
  });
});
