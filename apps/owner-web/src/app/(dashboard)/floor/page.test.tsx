// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FloorResponse, FloorTile } from "../../../lib/floor";
import FloorPage from "./page";

const tile: FloorTile = {
  table_id: "t1", label: "T1", state: "approval_needed", level: "amber", since: null, reason: null,
  reason_label: null, running_total: null, bill_id: null, call_id: null, sitting_open: true,
  waiting_for_open: false, pending_order_ids: ["o1"], pending_order_total: "500.00",
  pending_order_items: 2,
};
const floor: FloorResponse = {
  tiles: [tile], counts: { red: 0, amber: 1 }, thresholds: {}, server_time: new Date().toISOString(),
  timezone: "Asia/Karachi", service_extra_label: null, pay_forward_balance: 0,
};

const push = vi.fn();
let finishRefetch = () => {};
const refetch = vi.fn(() => new Promise<void>((r) => (finishRefetch = r)));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../../../lib/venue", () => ({
  useVenue: () => ({ venue: { slug: "v", currency: "PKR" } }),
  useSlugRef: (slug: string) => ({ current: slug }),
}));
vi.mock("../../../hooks/use-sse", () => ({
  useSse: () => ({ data: { floor, loadedAt: Date.now() }, error: null, refetch }),
}));
vi.mock("../../../components/PayForwardTile", () => ({ PayForwardTile: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  floor.tiles = [tile];
});

describe("Floor approve", () => {
  it("keeps the buttons disabled until the reload, then shows the server's 409 text", async () => {
    let answer: (res: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((r) => (answer = r)));
    vi.stubGlobal("fetch", fetchMock);
    render(<FloorPage />);

    const approve = screen.getByRole("button", { name: "Approve, T1" });
    const notNow = screen.getByRole("button", { name: "Not now, T1" });
    fireEvent.click(approve);
    await waitFor(() => expect(approve.hasAttribute("disabled")).toBe(true));
    expect(notNow.hasAttribute("disabled")).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("/api/restaurants/v/tables/t1/approve", expect.objectContaining({ method: "POST" }));

    answer(new Response(JSON.stringify({ detail: "This order has changed" }), { status: 409 }));
    await waitFor(() => expect(refetch).toHaveBeenCalled());
    expect(approve.hasAttribute("disabled")).toBe(true); // still waiting for the Floor to reload

    finishRefetch();
    expect(await screen.findByText("T1: This order has changed")).toBeTruthy();
    expect(approve.hasAttribute("disabled")).toBe(false);
  });
});

describe("Floor's other buttons", () => {
  const names = (role: "button" | "link") => screen.queryAllByRole(role).map((el) => el.getAttribute("aria-label"));
  it.each<[string, Partial<FloorTile>, string[], string[]]>([
    ["first order", {}, ["Approve, T1", "Not now, T1", "Close table, T1"], []],
    ["no order yet", { state: "seated" }, ["Close table, T1"], []],
    ["bill open", { state: "ordered", bill_id: "b1" }, [], ["Open bill, T1"]],
    ["called with a bill open", { state: "called", call_id: "c1", bill_id: "b1" }, ["Mark done, T1"], ["Open bill, T1"]],
    ["wants to pay", { state: "paying", bill_id: "b1" }, ["Settle bill, T1"], []],
    ["free", { state: "free", sitting_open: false }, ["Open table, T1"], []],
  ])("%s", (_, over, buttons, links) => {
    floor.tiles = [{ ...tile, ...over }];
    render(<FloorPage />);
    expect(names("button")).toEqual(buttons);
    expect(names("link")).toEqual(links);
  });
  it("opens the table's bill to settle it", () => {
    floor.tiles = [{ ...tile, state: "paying", bill_id: "b1" }];
    render(<FloorPage />);
    fireEvent.click(screen.getByRole("button", { name: "Settle bill, T1" }));
    expect(push).toHaveBeenCalledWith("/bills?bill=b1");
  });
});
