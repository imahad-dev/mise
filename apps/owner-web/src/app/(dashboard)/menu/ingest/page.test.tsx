// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import MenuIngestPage from "./page";

const { venueValue } = vi.hoisted(() => ({ venueValue: { venue: { slug: "v", currency: "PKR" } } }));
vi.mock("../../../../lib/venue", () => ({ useVenue: () => venueValue, useSlugRef: (slug: string) => ({ current: slug }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const dish = (over: object = {}) => ({
  id: "1", category: "Mains", price: "450", unit_cost: "0", allergens: ["milk", "tree_nuts"], allergen_verified: false, dietary_verified: false,
  translations: [{ language: "en", name: "Korma", description: "Slow cooked" }], ...over,
});
const read = async (reply: () => Response | Promise<Response>) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => reply());
  vi.stubGlobal("fetch", fetch);
  render(<MenuIngestPage />);
  fireEvent.click(screen.getByRole("button", { name: "Read the menu" }));
  return fetch;
};

describe("Add from a photo", () => {
  it("sends the same request and says it is reading", async () => {
    const fetch = await read(() => new Promise<Response>(() => undefined));
    expect(fetch.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body))])).toEqual([
      ["/api/restaurants/v/menu-items/ingest", { image_url: "https://example.com/menu.jpg", language: "en" }],
    ]);
    expect((screen.getByRole("button", { name: "Reading the photo…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("3 photos an hour in the demo")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/VLM|ingest|extract|IP\b/i);
  });

  it("is ready to read again after a switch of restaurant", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
    const { rerender } = render(<MenuIngestPage />);
    fireEvent.click(screen.getByRole("button", { name: "Read the menu" }));
    venueValue.venue = { slug: "w", currency: "PKR" };
    rerender(<MenuIngestPage />);
    venueValue.venue = { slug: "v", currency: "PKR" };
    expect((screen.getByRole("button", { name: "Read the menu" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows what it read as not checked, and that guests can already see it", async () => {
    await read(() => Response.json({
      created_count: 2,
      items: [dish(), dish({ id: "2", allergens: [], translations: [{ language: "ur", name: "کڑاہی", description: "" }] })],
    }));
    expect(await screen.findByRole("heading", { name: "Check these now" })).toBeTruthy();
    // The server holds read dishes until the owner checks them, so the page must say so.
    expect(screen.getByRole("status").textContent).toBe(
      "2 dishes added. Guests won't see them until you check each one's name, price, allergens and diet in Menu.",
    );
    expect(screen.getByText("Contains milk, tree nuts")).toBeTruthy();
    expect(screen.getByText("No allergens listed")).toBeTruthy();
    expect(screen.getAllByText("Not checked")).toHaveLength(2); // also the dish with no allergens read
    expect(screen.getByText("کڑاہی").getAttribute("dir")).toBe("auto");
    expect(screen.getByRole("link", { name: "Check in Menu" }).getAttribute("href")).toBe("/menu");
  });

  it("says when the photo held no dishes", async () => {
    await read(() => Response.json({ created_count: 0, items: [] }));
    expect((await screen.findByRole("status")).textContent).toBe("No dishes found in this photo. Nothing was added.");
  });

  it("says what to change when the language or address is refused", async () => {
    await read(() => Response.json({ detail: "This venue doesn't offer that language" }, { status: 422 }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Choose a language this restaurant's menu uses, and a photo address that starts with https://.",
    );
  });

  it("names the demo limit only when that is what stopped it", async () => {
    await read(() => Response.json({ detail: "Demo limit reached: maximum 3 menu ingestions per hour per IP" }, { status: 429 }));
    expect((await screen.findByRole("alert")).textContent).toBe("That was 3 photos in an hour, the most the demo allows. Try again later.");
    cleanup();
    await read(() => Response.json({ detail: "ai_unavailable" }, { status: 429 }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the photo (429). Try again later.");
    cleanup();
    await read(() => Promise.reject(new TypeError("Failed to fetch")));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Connection lost. Dishes may already have been added: check Menu before you try again.",
    );
    cleanup();
    await read(() => new Response("Internal Server Error", { status: 500 })); // the proxy, when the API's answer is lost
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't finish reading the photo (500). Dishes may already have been added: check Menu before you try again.",
    );
  });
});
