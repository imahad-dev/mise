// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ServesEditor } from "./ServesEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sent = (fetchMock: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return { url, body: JSON.parse(String(init.body)) };
};

describe("ServesEditor", () => {
  it("saves the dish figure, empty max as null", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const onSaved = vi.fn();
    render(<ServesEditor slug="v" itemId="d1" servesMin={null} servesMax={null} sizes={[]} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Dish serves from"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save serves" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent(fetchMock)).toEqual({
      url: "/api/restaurants/v/menu-items/d1",
      body: { serves_min: 2, serves_max: null },
    });
  });

  it("saves one figure per size", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const sizes = [
      { id: "s1", label: "Half", price: "900", unit_cost: "300", serves_min: 1, serves_max: 2 },
      { id: "s2", label: "Full", price: "1700", unit_cost: "600", serves_min: null, serves_max: null },
    ];
    render(<ServesEditor slug="v" itemId="d1" servesMin={null} servesMax={null} sizes={sizes} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("Full serves from"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Full serves up to"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save serves" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent(fetchMock).body).toEqual({
      sizes: [
        { id: "s1", serves_min: 1, serves_max: 2 },
        { id: "s2", serves_min: 3, serves_max: 4 },
      ],
    });
  });

  it("explains a refused figure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 422 })));
    const onSaved = vi.fn();
    render(<ServesEditor slug="v" itemId="d1" servesMin={4} servesMax={3} sizes={[]} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole("button", { name: "Save serves" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/at least the first/));
    expect(onSaved).not.toHaveBeenCalled();
  });
});
