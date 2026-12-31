// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AllergyLine } from "./AllergyPicker";

// jsdom has no <dialog> modal methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (allergens: string[], diets: string[] = [], onSaved = vi.fn(async () => {})) => {
  render(<AllergyLine lang="en" needs={{ allergens, diets }} onSaved={onSaved} />);
  return onSaved;
};

describe("AllergyLine", () => {
  it("says what the guest avoids", () => {
    show(["peanuts", "milk"], ["vegetarian"]);
    expect(screen.getByText("Avoiding: Peanuts, Milk · Vegetarian")).toBeTruthy();
  });

  it("says so when there is no allergy", () => {
    show([]);
    expect(screen.getByText("No allergies")).toBeTruthy();
  });

  it("saves a changed choice for the visit, then reloads the menu", async () => {
    const f = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", f);
    const onSaved = show(["peanuts"]);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByRole("button", { name: "Peanuts" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Milk" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect([url, init.method]).toEqual(["/api/guest/session", "PATCH"]);
    expect(JSON.parse(init.body as string)).toEqual({ allergens_to_avoid: ["peanuts", "milk"], dietary_preferences: [] });
  });

  it("keeps the choices on screen when saving fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const onSaved = show([]);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Milk" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save. Please try again.");
    expect(screen.getByRole("button", { name: "Milk" }).getAttribute("aria-pressed")).toBe("true");
    expect(onSaved).not.toHaveBeenCalled();
  });
});
