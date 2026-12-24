// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BillDetail } from "../lib/bill";
import { BillSheet, type BillSheetProps } from "./BillSheet";

vi.mock("../lib/venue", () => ({ useSlugRef: (slug: string) => ({ current: slug }) }));

beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const preview = (method: string, label: string, total: string) => ({
  method, label, payment_class: "standard" as const, tax_rate: "0.16", tax_amount: "9.60", total, tax_included: false,
});
const bill = (total: string, over: Partial<BillDetail> = {}): BillDetail => ({
  id: "b1", bill_no: 12, table_label: "T6", status: "open", opened_at: "2026-12-24T15:00:00Z", order_count: 1, subtotal: "60.00",
  bill_requested_at: null, claim: null, cancelled_at: null, cancel_reason: null, lines: [], preview_standard: null, preview_digital: null,
  payment_method: null, payment_reference: null, tax_jurisdiction: "PB", tax_pricing: null, service_charge_rate: "0", service_charge_amount: "0",
  tax_rate: null, tax_amount: null, total: null, settled_at: null, restaurant_name: "Angeethi House", restaurant_city: "Lahore",
  restaurant_timezone: "Asia/Karachi", currency: "PKR",
  methods: [preview("cash", "Cash", total), preview("card", "Card", total)],
  amount_due_after_claim: null, reused_reference_bill_no: null, reused_reference_open_bill_no: null, orders: [],
  settled_by_name: null, cancelled_by_name: null, ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const confirmButton = () => screen.findByRole<HTMLButtonElement>("button", { name: "Confirm received" });

function open(settleReply: Response, props: Partial<BillSheetProps> = {}, load: (url: string) => Response | Promise<Response> = () => json(bill("69.60"))) {
  const onSettled = vi.fn();
  const onChanged = vi.fn();
  const calls: { url: string; body: unknown }[] = [];
  const loads: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return settleReply;
    }
    loads.push(url);
    return load(url);
  }));
  // New callbacks on every render, as a page passes them.
  const sheet = (over: Partial<BillSheetProps> = {}) => (
    <BillSheet slug="v" billId="b1" version={0} onClose={() => {}} onChanged={() => onChanged()} onSettled={(b) => onSettled(b)} {...props} {...over} />
  );
  const { rerender } = render(sheet());
  return { onSettled, onChanged, calls, loads, update: (over: Partial<BillSheetProps>) => rerender(sheet(over)) };
}

describe("BillSheet", () => {
  it("settles with the method and total that were on screen", async () => {
    const { onSettled, calls } = open(json({}));
    fireEvent.click(await confirmButton());
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/restaurants/v/bills/b1/settle");
    expect(calls[0].body).toMatchObject({ payment_method: "cash", expected_method: "cash", expected_total: "69.60" });
  });

  it("shows the fresh bill and does not finish when the total has changed", async () => {
    const { onSettled, onChanged } = open(json({ detail: "Bill changed", bill: bill("139.20") }, 409));
    fireEvent.click(await confirmButton());
    expect(await screen.findByText("The bill changed — check the new total")).toBeTruthy();
    expect(screen.getAllByText(/139/).length).toBeGreaterThan(0);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onSettled).not.toHaveBeenCalled();
  });

  it("sends one settle for a double tap", async () => {
    const { onSettled, calls } = open(json({}));
    const confirm = await confirmButton();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
  });

  it("loads once on opening, reloads on a bill event and keeps the method staff chose", async () => {
    const { loads, update } = open(json({}), { version: 3 });
    await confirmButton();
    update({}); // new callbacks alone load nothing
    expect(loads).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: /Card/ }));
    update({ version: 4 });
    await waitFor(() => expect(loads).toHaveLength(2));
    await confirmButton();
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /Card/ }).checked).toBe(true);
  });

  it("never shows one bill under another: hides it at once and drops its late reply", async () => {
    let replyLate!: (r: Response) => void;
    const late = new Promise<Response>((resolve) => { replyLate = resolve; });
    let firstLoads = 0;
    const { update } = open(json({}), {}, (url) => {
      if (url.endsWith("/b2")) return json(bill("20.00", { id: "b2", bill_no: 13, table_label: "T7" }));
      return ++firstLoads === 1 ? json(bill("69.60")) : late;
    });
    await confirmButton();
    update({ version: 1 }); // a reload of the first bill is on its way
    update({ version: 1, billId: "b2" });
    expect(screen.queryByText(/Table T6/)).toBeNull();
    expect((await screen.findAllByText(/Table T7/)).length).toBeGreaterThan(0);
    replyLate(json(bill("999.00")));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/Table T6/)).toBeNull();
  });

  it("starts the same bill afresh when it is opened again after closing", async () => {
    const { loads, update } = open(json({}));
    await confirmButton();
    fireEvent.click(screen.getByRole("radio", { name: /Card/ }));
    update({ billId: null, version: 5 });
    expect(loads).toHaveLength(1);
    expect(screen.queryByText(/Table T6/)).toBeNull();
    update({ version: 5 });
    await confirmButton();
    expect(loads).toHaveLength(2);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /Cash/ }).checked).toBe(true);
  });
});
