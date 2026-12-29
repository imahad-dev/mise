// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { OwnerMenuItem } from "../lib/menu";
import { DishEditor } from "./DishEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const dish = {
  id: "d1", category: "Mains", price: "900.00", unit_cost: "300.00", allergens: ["milk"], sizes: [],
  is_vegetarian: true, is_vegan: false, is_gluten_free: false,
  translations: [{ language: "en", name: "Kroma", description: null }],
} as unknown as OwnerMenuItem;

function setup(over: Partial<OwnerMenuItem> = {}, reply = () => new Response(JSON.stringify({ ...dish, ...over })), languages = ["en"]) {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => reply());
  vi.stubGlobal("fetch", fetchMock);
  const onSaved = vi.fn();
  const onUnsaved = vi.fn();
  render(<DishEditor slug="v" dish={{ ...dish, ...over }} languages={languages} sections={["Mains"]} onSaved={onSaved} onUnsaved={onUnsaved} />);
  return { fetchMock, onSaved, onUnsaved, sent: () => JSON.parse(String(fetchMock.mock.calls.at(-1)![1].body)) };
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save dish" }));

describe("DishEditor", () => {
  it("sends only what changed, and nothing when nothing did", async () => {
    const { fetchMock, onSaved, onUnsaved, sent } = setup();
    save();
    expect(fetchMock).not.toHaveBeenCalled();
    type("Name", "Korma");
    type("Price", "950");
    expect(onUnsaved).toHaveBeenLastCalledWith(true);
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent()).toEqual({
      translations: [{ language: "en", name: "Korma", description: "" }],
      price: "950",
      unit_cost: "300",
    });
    await waitFor(() => expect(onUnsaved).toHaveBeenLastCalledWith(false));
  });

  it("corrects allergens, and ticking one twice is no change", async () => {
    const { onSaved, onUnsaved, sent } = setup();
    fireEvent.click(screen.getByLabelText("gluten"));
    fireEvent.click(screen.getByLabelText("gluten"));
    expect(onUnsaved).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByLabelText("tree nuts"));
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent()).toEqual({ allergens: ["milk", "tree_nuts"] });
  });

  it("prices each size", async () => {
    const size = (id: string, label: string, price: string) => ({ id, label, price, unit_cost: "300.00", serves_min: null, serves_max: null });
    const { onSaved, sent } = setup({ sizes: [size("s1", "Half", "900.00"), size("s2", "Full", "1700.00")] });
    expect(screen.queryByLabelText("Price")).toBeNull();
    type("Full Price", "1800");
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    // Only the size that changed: another screen may have edited the other one.
    expect(sent()).toEqual({ sizes: [{ id: "s2", label: "Full", price: "1800", unit_cost: "300" }] });
  });

  it("gives a dish sizes, the first at the dish's own price", async () => {
    const { onSaved, sent } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Add a size" }));
    type("Size 1", "Half");
    fireEvent.click(screen.getByRole("button", { name: "Add a size" }));
    type("Size 2", "Full");
    type("Full Price", "1700");
    type("Full Cost", "600");
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent()).toEqual({
      sizes: [{ label: "Half", price: "900", unit_cost: "300" }, { label: "Full", price: "1700", unit_cost: "600" }],
    });
  });

  it("removes sizes, and prices the dish on its own once none are left", async () => {
    const size = (id: string, label: string, price: string) => ({ id, label, price, unit_cost: "300.00", serves_min: null, serves_max: null });
    const { onSaved, onUnsaved, sent } = setup({ sizes: [size("s1", "Half", "900.00"), size("s2", "Full", "1700.00")] });
    fireEvent.click(screen.getByRole("button", { name: "Add a size" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove size Size 3" }));
    expect(onUnsaved).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove size Half" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove size Full" }));
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent()).toEqual({ remove_sizes: ["s1", "s2"], price: "1700", unit_cost: "300" });
  });

  it("shows the server's reason and keeps what was typed", async () => {
    const { onSaved } = setup({}, () => new Response(JSON.stringify({ detail: "A gluten-free dish can't contain gluten" }), { status: 422 }));
    type("Name", "Korma");
    save();
    expect((await screen.findByRole("alert")).textContent).toContain("can't contain gluten");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Korma");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("adds the Urdu name a dish lacks, and leaves it out while it is empty", async () => {
    const { onSaved, sent } = setup({}, undefined, ["en", "ur"]);
    type("Name in English", "Korma");
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ translations: [{ language: "en", name: "Korma", description: "" }] });
    type("Name in Urdu", "قورمہ");
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    expect(sent()).toEqual({ translations: [{ language: "ur", name: "قورمہ", description: "" }] });
  });
});
