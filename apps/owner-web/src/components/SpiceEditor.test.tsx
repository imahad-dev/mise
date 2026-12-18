// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SpiceEditor } from "./SpiceEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const body = (call: unknown) => JSON.parse(String((call as [string, RequestInit])[1].body));

describe("SpiceEditor", () => {
  it("saves the chosen level and can clear it", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const onSaved = vi.fn();
    render(<SpiceEditor slug="tikka-town" itemId="d1" level={null} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Spice level"), { target: { value: "3" } });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("/api/restaurants/tikka-town/menu-items/d1");
    expect(body(fetchMock.mock.calls[0])).toEqual({ spice_level: 3 });
    fireEvent.change(screen.getByLabelText("Spice level"), { target: { value: "" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(body(fetchMock.mock.calls[1])).toEqual({ spice_level: null });
  });

  it("says when saving fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<SpiceEditor slug="s" itemId="d1" level={1} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("Spice level"), { target: { value: "2" } });
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
