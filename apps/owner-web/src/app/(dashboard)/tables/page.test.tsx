// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TablesPage from "./page";

const { venueValue } = vi.hoisted(() => ({ venueValue: { venue: { slug: "v" } } }));
vi.mock("../../../lib/venue", () => ({ useVenue: () => venueValue }));
vi.mock("../../../lib/venue-fonts", () => ({ VENUE_DISPLAY_CLASS: {} }));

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
