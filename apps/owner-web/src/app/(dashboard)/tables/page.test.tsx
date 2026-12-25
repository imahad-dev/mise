// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TablesPage from "./page";

const { venueValue } = vi.hoisted(() => ({ venueValue: { venue: { slug: "v" } } }));
vi.mock("../../../lib/venue", () => ({ useVenue: () => venueValue }));
vi.mock("../../../lib/venue-fonts", () => ({ VENUE_DISPLAY_CLASS: {} }));
const { toDataURL } = vi.hoisted(() => ({ toDataURL: vi.fn<(url: string, options: object) => Promise<string>>(async (url) => `data:${url}`) }));
vi.mock("qrcode", () => ({ default: { toDataURL } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Tables page settings", () => {
  it("shows the saved Google link and sends it back on the next save", async () => {
    const link = "https://g.page/r/a/review";
    const settings = {
      payment_details: {}, service_extra_label: null, pickup_prefix: null, sitting_code_required: false,
      wifi_name: null, wifi_password: null, google_review_url: link, service_charge_rate: "0",
      service_charge_allowed: false, tax_rule: null,
    };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      void init;
      return new Response(JSON.stringify(url.endsWith("/tables") ? [] : settings));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<TablesPage />);
    expect(((await screen.findByLabelText(/^Google review link/)) as HTMLInputElement).value).toBe(link);
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await screen.findByText("Saved");
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body)).google_review_url).toBe(link);
  });
});

describe("Tables page cards", () => {
  const show = (reply: () => Response | Promise<Response>) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("/tables") ? reply() : new Response("{}", { status: 500 }))));
    render(<TablesPage />);
  };
  const table = (label: string, kind = "table") => ({ id: label, restaurant_id: "r", label, qr_token: "t", guest_url: `https://guest.example/q/${label}`, kind });

  it("prints one card for each code, the counter first, and each code holds its own address", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    show(() => Response.json([table("T1"), table("Pickup", "counter")]));
    fireEvent.click(await screen.findByRole("button", { name: "Print all QR codes" }));
    expect(print).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Tables and QR codes");
    const codes = screen.getAllByAltText(/^QR code for/);
    expect(codes.map((c) => [c.getAttribute("alt"), c.getAttribute("src")])).toEqual([
      ["QR code for Pickup", "data:https://guest.example/q/Pickup"],
      ["QR code for T1", "data:https://guest.example/q/T1"],
    ]);
    expect(toDataURL.mock.calls[0][1]).toEqual({ width: 320, margin: 2, color: { dark: "#000000", light: "#ffffff" } });
    // Its colours and type are pinned in globals.css; tokens.test.ts holds them.
    expect(codes.every((c) => c.closest(".qr-card"))).toBe(true);
  });

  it("keeps the title while loading, and says when there are none or they failed", async () => {
    show(() => new Promise<Response>(() => undefined));
    expect(screen.getByRole("heading", { name: "Tables and QR codes" })).toBeTruthy();
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Print all QR codes" })).toBeNull();
    cleanup();
    show(() => Response.json([]));
    expect(await screen.findByText("No tables yet.")).toBeTruthy();
    cleanup();
    show(() => new Response("{}", { status: 503 }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't load the tables (503). Reload to try again.");
    cleanup();
    show(() => Promise.reject(new TypeError("Failed to fetch")));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't load the tables. Reload to try again.");
  });
});
