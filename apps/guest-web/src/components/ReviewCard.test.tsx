// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GuestReview } from "../lib/pay";
import { ReviewCard } from "./ReviewCard";

const review = (over: Partial<GuestReview> = {}): GuestReview => ({
  sent: false,
  dishes: [
    { menu_item_id: "k", name: "Karahi" },
    { menu_item_id: "n", name: "Naan" },
  ],
  google_url: "https://g.page/r/abc/review",
  ...over,
});
const card = (r = review()) => <ReviewCard lang="en" orderId="o1" review={r} />;
const star = (n: number) => screen.getByRole("radio", { name: `${n} out of 5 stars` }) as HTMLInputElement;
const comment = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const google = () => screen.getByRole("link", { name: "Review us on Google" });
const thanked = () => waitFor(() => expect(screen.getByRole("status").textContent).toBe("Thank you for your feedback!"));
const answer = (status: number, body: unknown = {}) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ReviewCard", () => {
  it("asks for stars first, then sends stars, thumbs and comment", async () => {
    const fetchMock = answer(201);
    render(card());
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    fireEvent.click(star(4));
    fireEvent.click(screen.getByRole("button", { name: "Liked Karahi" }));
    fireEvent.click(screen.getByRole("button", { name: "Didn't like Naan" }));
    fireEvent.change(comment(), { target: { value: "Lovely" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await thanked();
    expect(screen.queryByRole("radio")).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/guest/bill/review?order_id=o1");
    expect(JSON.parse(String(init.body))).toEqual({
      stars: 4,
      dishes: [{ menu_item_id: "k", liked: true }, { menu_item_id: "n", liked: false }],
      comment: "Lovely",
    });
  });

  it("changes a thumb, and clears it on a second tap", () => {
    render(card());
    fireEvent.click(star(3));
    const up = screen.getByRole("button", { name: "Liked Karahi" });
    const down = screen.getByRole("button", { name: "Didn't like Karahi" });
    fireEvent.click(up);
    expect(up.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(down);
    expect([up, down].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    fireEvent.click(down);
    expect(down.getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps a half-filled form when the bill refreshes", () => {
    const { rerender } = render(card());
    fireEvent.click(star(2));
    fireEvent.change(comment(), { target: { value: "Cold na" } });
    rerender(card(review()));
    expect(star(2).checked).toBe(true);
    expect(comment().value).toBe("Cold na");
  });

  it("keeps the form after a failed send", async () => {
    answer(500);
    render(card());
    fireEvent.click(star(2));
    fireEvent.click(screen.getByRole("button", { name: "Liked Karahi" }));
    fireEvent.change(comment(), { target: { value: "Cold" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toContain("didn't go through");
    expect(star(2).checked).toBe(true);
    expect(comment().value).toBe("Cold");
    expect(screen.getByRole("button", { name: "Liked Karahi" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says thank you when another tab already sent it", async () => {
    answer(409, { detail: "You have already sent a review" });
    render(card());
    fireEvent.click(star(5));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await thanked();
  });

  it("does not say thank you for any other 409", async () => {
    answer(409, { detail: "This order can't be reviewed yet" });
    render(card());
    fireEvent.click(star(5));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("sends no thumb the guest never tapped, or cleared", async () => {
    const fetchMock = answer(201);
    render(card());
    fireEvent.click(star(3));
    fireEvent.click(screen.getByRole("button", { name: "Liked Karahi" }));
    fireEvent.click(screen.getByRole("button", { name: "Liked Karahi" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await thanked();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).dishes).toEqual([]);
  });

  it.each([1, 5])("offers Google before and after a %i-star review", async (n) => {
    answer(201);
    render(card());
    expect(google().getAttribute("rel")).toBe("noopener noreferrer");
    fireEvent.click(star(n));
    expect(google()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await thanked();
    expect(google().getAttribute("href")).toBe("https://g.page/r/abc/review");
  });

  it("shows only the thank you after a reload, and no link when the venue has none", async () => {
    render(card(review({ sent: true, google_url: null })));
    await thanked();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("moves focus to the thank you once sent", async () => {
    answer(201);
    render(card());
    fireEvent.click(star(4));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await thanked();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status"))); // the effect runs after the text shows
  });

  it("leaves focus where the guest moved it while sending", async () => {
    answer(201);
    const page = <>{card()}<button>Call waiter</button></>;
    const { rerender } = render(page);
    fireEvent.click(star(4));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const elsewhere = screen.getByRole("button", { name: "Call waiter" });
    elsewhere.focus();
    await thanked();
    rerender(page); // runs the pending focus effect first
    expect(document.activeElement).toBe(elsewhere);
  });

  it("takes no focus on a page that loads already sent", async () => {
    render(card(review({ sent: true })));
    await thanked();
    expect(document.activeElement).toBe(document.body);
  });

  it("lets an empty comment follow the page direction", () => {
    render(card());
    fireEvent.click(star(3));
    expect(comment().hasAttribute("dir")).toBe(false);
    fireEvent.change(comment(), { target: { value: "Good" } });
    expect(comment().getAttribute("dir")).toBe("auto");
  });
});
