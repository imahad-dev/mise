// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ur } from "../i18n";
import { DishSheet, type DishSheetItem } from "./DishSheet";

// jsdom has no <dialog> modal methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});
afterEach(cleanup);

const base: DishSheetItem = { id: "d", name: "Karahi", price: "1000", allergen_status: "no_declared_match" };
const show = (item: DishSheetItem) =>
  render(<DishSheet item={item} lang="ur" dict={ur} formatPrice={(n) => String(n)} dietary={[]} onClose={() => {}} onAdd={() => {}} />);
const figures = (c: HTMLElement) => [...c.querySelectorAll(".figure")].map((e) => e.textContent);

describe("DishSheet serves", () => {
  it("wraps the dish's serves figure in the left-to-right figure face", () => {
    const { container } = show({ ...base, serves_min: 3, serves_max: 4 });
    expect(figures(container)).toContain("3–4");
  });

  it("shows each size's figure and hides the dish-level line when there are sizes", () => {
    const { container } = show({
      ...base,
      serves_min: 9,
      options: [
        { id: "a", label: "Half", price: "600", serves_min: 2, serves_max: null },
        { id: "b", label: "Full", price: "1000", serves_min: 3, serves_max: 4 },
      ],
    });
    const f = figures(container);
    expect(f).toContain("2");
    expect(f).toContain("3–4");
    expect(f).not.toContain("9");
  });

  it("a size with no figure of its own shows the dish's, like the menu card", () => {
    const { container } = show({
      ...base,
      serves_min: 3,
      serves_max: 4,
      options: [
        { id: "a", label: "Half", price: "600", serves_min: null, serves_max: null },
        { id: "b", label: "Full", price: "1000", serves_min: 5, serves_max: null },
      ],
    });
    // the dish's max belongs to the dish's min: it never stretches a size's own figure
    const f = figures(container);
    expect(f).toContain("3–4");
    expect(f).toContain("5");
    expect(f).not.toContain("5–4");
  });
});

describe("DishSheet allergens", () => {
  it("shows the allergen chip unless the guest said they have no allergies", () => {
    const item: DishSheetItem = { ...base, allergen_status: "unverified" };
    show(item);
    expect(screen.queryByTestId("allergen-chip-unverified")).not.toBeNull();
    cleanup();
    render(<DishSheet item={item} noAllergies lang="ur" dict={ur} formatPrice={(n) => String(n)} dietary={[]} onClose={() => {}} onAdd={() => {}} />);
    expect(screen.queryByTestId("allergen-chip-unverified")).toBeNull();
  });
});

describe("DishSheet spice", () => {
  it("shows the spice level when the venue set one, and nothing when it did not", () => {
    const { rerender } = show({ ...base, spice_level: 1 });
    expect(screen.getByText(ur.dish.spice[1])).toBeTruthy();
    rerender(<DishSheet item={{ ...base, spice_level: null }} lang="ur" dict={ur} formatPrice={(n) => String(n)} dietary={[]} onClose={() => {}} onAdd={() => {}} />);
    expect(screen.queryByText(ur.dish.spice[1])).toBeNull();
  });
});
