// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ReviewsPage from "./page";

const { venueValue } = vi.hoisted(() => ({ venueValue: { venue: { slug: "v" } } }));
vi.mock("../../../lib/venue", () => ({ useVenue: () => venueValue }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (status: number, body: unknown = {}) => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
  render(<ReviewsPage />);
};

describe("Reviews page", () => {
  it("shows the summary, disliked dishes and each review", async () => {
    show(200, {
      timezone: "Asia/Karachi",
      summary: { count: 12, average: "4.3" },
      disliked: [{ name: "Naan", down: 3, up: 1 }],
      reviews: [
        {
          stars: 2, comment: "<b>Cold</b>", created_at: "2026-12-21T20:00:00Z", table_label: "T4",
          dishes: [{ name: "Naan", liked: false }, { name: "Karahi", liked: true }],
        },
      ],
    });
    expect(await screen.findByText("4.3")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("3 didn't like it, 1 liked it")).toBeTruthy();
    expect(screen.getByText("2 of 5 stars")).toBeTruthy();
    expect(screen.getByText("<b>Cold</b>").getAttribute("dir")).toBe("auto"); // plain text
    expect(screen.getByText("Liked: Karahi")).toBeTruthy();
    expect(screen.getByText("Didn't like: Naan")).toBeTruthy();
    expect(screen.getByText(/^T4 · 22.Dec.2026/)).toBeTruthy(); // 8 pm UTC is the 22nd in Karachi
  });

  it("explains an empty page", async () => {
    show(200, { timezone: "UTC", summary: { count: 0, average: null }, disliked: [], reviews: [] });
    expect(await screen.findByText("No reviews yet. Guests can leave one after they pay.")).toBeTruthy();
  });

  it("tells staff the page is for owners", async () => {
    show(403);
    expect(await screen.findByText("Only owners can see reviews.")).toBeTruthy();
  });

  it("says when loading failed", async () => {
    show(500);
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't load reviews. Reload to try again.");
  });
});
