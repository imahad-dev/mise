// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BillDetail } from "../lib/bill";
import { BillSheet, type BillSheetProps } from "./BillSheet";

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
const claim = (over: Partial<NonNullable<BillDetail["claim"]>> = {}) => ({
  method: "cash", reference: null, total: "69.60", claimed_at: "2026-12-24T16:00:00Z", service_included: false, ...over,
});
const order = {
  order_id: "o1", placed_at: "2026-12-24T15:00:00Z", status: "placed", device_label: "Phone 1", joined_late: false, voided: false, void_reason: null, lines: [],
};
/** A promise the test settles when it wants. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
/** A reply whose status has arrived and whose body has not. */
const slowBody = (status: number, body: Promise<unknown>) => ({ ok: status < 300, status, json: () => body }) as Response;
const settleDown = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const confirmButton = () => screen.findByRole<HTMLButtonElement>("button", { name: "Confirm received" });

function open(settleReply: Response | Promise<Response>, props: Partial<BillSheetProps> = {}, load: (url: string) => Response | Promise<Response> = () => json(bill("69.60"))) {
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

const second = bill("20.00", { id: "b2", bill_no: 13, table_label: "T7" });
const twoBills = (first = bill("69.60")) => (url: string) => json(url.endsWith("/b2") ? second : first);

describe("BillSheet", () => {
  it("settles with the method and total that were on screen", async () => {
    const { onSettled, calls } = open(json({}));
    fireEvent.click(await confirmButton());
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/restaurants/v/bills/b1/settle");
    expect(calls[0].body).toMatchObject({ payment_method: "cash", expected_method: "cash", expected_total: "69.60" });
  });

  it("settles as card when staff choose card", async () => {
    const { onSettled, calls } = open(json({}), {}, () => json(bill("69.60", { methods: [preview("cash", "Cash", "69.60"), preview("card", "Card", "64.80")] })));
    await confirmButton();
    fireEvent.click(screen.getByRole("radio", { name: /Card/ }));
    fireEvent.click(await confirmButton());
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls[0].body).toMatchObject({ payment_method: "card", expected_method: "card", expected_total: "64.80" });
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
    const late = later<Response>();
    let firstLoads = 0;
    const { update } = open(json({}), {}, (url) => (url.endsWith("/b2") ? json(second) : ++firstLoads === 1 ? json(bill("69.60")) : late.promise));
    await confirmButton();
    update({ version: 1 }); // a reload of the first bill is on its way
    update({ version: 1, billId: "b2" });
    expect(screen.queryByText(/Table T6/)).toBeNull();
    expect((await screen.findAllByText(/Table T7/)).length).toBeGreaterThan(0);
    late.resolve(json(bill("999.00")));
    await settleDown();
    expect(screen.queryByText(/Table T6/)).toBeNull();
    expect(screen.getAllByText(/Table T7/).length).toBeGreaterThan(0);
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

  it.each([
    ["closed the sheet", { billId: null }],
    ["changed venue", { slug: "other" }],
  ])("does not finish a settle once staff %s", async (_, left) => {
    const reply = later<Response>();
    const { onSettled, calls, update } = open(reply.promise);
    fireEvent.click(await confirmButton());
    expect(calls).toHaveLength(1);
    update(left);
    reply.resolve(json({}));
    await settleDown();
    expect(onSettled).not.toHaveBeenCalled();
  });

  const refused = { detail: "Bill changed", bill: bill("139.20") };
  it.each<[string, number, unknown]>([
    ["a refused total", 409, refused],
    ["another refusal", 409, { detail: "Reference already used on bill 7" }],
    ["a server error", 500, { detail: "Settle failed" }],
  ])("keeps %s of the first bill's settle off the second when its body is slow", async (_, status, content) => {
    const body = later<unknown>();
    const { update } = open(slowBody(status, body.promise), {}, twoBills());
    fireEvent.click(await confirmButton());
    await settleDown(); // the status has arrived
    update({ billId: "b2" });
    await screen.findAllByText(/Table T7/);
    body.resolve(content);
    await settleDown();
    expect(screen.getAllByText(/Table T7/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await confirmButton()).disabled).toBe(false);
  });

  it("keeps the first bill's network error off the second", async () => {
    const reply = later<Response>();
    const { update } = open(reply.promise, {}, twoBills());
    fireEvent.click(await confirmButton());
    update({ billId: "b2" });
    await screen.findAllByText(/Table T7/);
    reply.reject(new Error("offline"));
    await settleDown();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each<[string, number, unknown]>([
    ["success", 200, bill("9.00")],
    ["refusal", 409, { detail: "Order already voided" }],
    ["claim question", 409, { detail: "The guest says they paid", claim: {} }],
    ["error", 500, { detail: "Void failed" }],
    ["network error", 0, null],
  ])("keeps a void's late %s off the second bill", async (_, status, content) => {
    const reply = later<Response>();
    const body = later<unknown>();
    const secondLoad = later<Response>();
    const { update } = open(reply.promise, {}, (url) => (url.endsWith("/b2") ? secondLoad.promise : json(bill("69.60", { orders: [order] }))));
    await confirmButton();
    fireEvent.click(screen.getByRole("button", { name: "Void Phone 1 order" }));
    fireEvent.click(screen.getByRole("button", { name: "Void order" }));
    if (status) reply.resolve(slowBody(status, body.promise));
    await settleDown();
    update({ billId: "b2" });
    if (status) body.resolve(content);
    else reply.reject(new Error("offline"));
    await settleDown();
    expect(screen.queryByText(/Table T6/)).toBeNull();
    // Hidden too: the void sheet has closed, and must not keep the message.
    expect(screen.queryByRole("alert", { hidden: true })).toBeNull();
    secondLoad.resolve(json(second));
    expect((await screen.findAllByText(/Table T7/)).length).toBeGreaterThan(0);
  });

  it("drops the first bill when its slow body arrives while the second is loading", async () => {
    const body = later<unknown>();
    const secondLoad = later<Response>();
    const { update } = open(json({}), {}, (url) => (url.endsWith("/b2") ? secondLoad.promise : slowBody(200, body.promise)));
    await settleDown();
    update({ billId: "b2" });
    body.resolve(bill("69.60"));
    await settleDown();
    expect(screen.queryByText(/Table T6/)).toBeNull();
    secondLoad.resolve(json(second));
    expect((await screen.findAllByText(/Table T7/)).length).toBeGreaterThan(0);
  });

  it("shows and settles a bill whose link writes the id in capitals", async () => {
    const { onSettled, loads, calls } = open(json({}), { billId: "B1" });
    fireEvent.click(await confirmButton());
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(loads).toEqual(["/api/restaurants/v/bills/B1"]);
    expect(calls[0].url).toBe("/api/restaurants/v/bills/b1/settle");
  });

  it("keeps the newer reload when an older one answers last", async () => {
    const slow = later<Response>();
    const replies = [json(bill("69.60")), slow.promise, json(bill("139.20"))];
    const { update } = open(json({}), {}, () => replies.shift()!);
    await confirmButton();
    update({ version: 1 });
    update({ version: 2 });
    await screen.findByText("The bill changed — check the new total");
    slow.resolve(json(bill("69.60")));
    await settleDown();
    expect(screen.getByRole("radio", { name: /Cash/ }).closest("label")?.textContent).toContain("139");
  });

  it("says the bill changed, but keeps a newer reload, when a refused settle answers last", async () => {
    const reply = later<Response>();
    const { update, loads } = open(reply.promise);
    fireEvent.click(await confirmButton());
    update({ version: 1 });
    await waitFor(() => expect(loads).toHaveLength(2));
    await settleDown();
    reply.resolve(json(refused, 409));
    expect(await screen.findByText("The bill changed — check the new total")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Cash/ }).closest("label")?.textContent).not.toContain("139");
  });

  it("does not show an older reload's error over a newer bill", async () => {
    const slow = later<Response>();
    const replies = [json(bill("69.60")), slow.promise, json(bill("69.60"))];
    const { update } = open(json({}), {}, () => replies.shift()!);
    await confirmButton();
    update({ version: 1 });
    update({ version: 2 });
    await settleDown();
    slow.reject(new Error("offline"));
    await settleDown();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("blocks a reused reference until staff tick that they checked", async () => {
    const reused = bill("69.60", {
      claim: claim({ method: "card", reference: "TX1" }), reused_reference_bill_no: 7,
    });
    const { onSettled, calls } = open(json({}), {}, () => json(reused));
    expect((await confirmButton()).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect((await confirmButton()).disabled).toBe(false);
    fireEvent.click(await confirmButton());
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls[0].body).toMatchObject({ acknowledge_reused_reference: true });
  });

  it("blocks a service choice unlike the guest's until staff tick it", async () => {
    const withService = bill("69.60", { claim: claim({ service_included: true }), service_charge_rate: "0.1", service_charge_amount: "6.00" });
    const { onSettled, calls } = open(json({}), {}, () => json(withService));
    expect((await confirmButton()).disabled).toBe(false);
    fireEvent.click(screen.getByRole("switch"));
    expect((await confirmButton()).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect((await confirmButton()).disabled).toBe(false);
    fireEvent.click(await confirmButton());
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls[0].body).toMatchObject({ service_included: false, acknowledge_service_change: true, expected_total: "69.60" });
  });

  it("prices every method row as it would be charged with the service choice on screen", async () => {
    const withService = bill("14.95", { currency: "GBP", service_charge_rate: "0.1", service_charge_amount: "1.50" });
    const { onSettled, calls } = open(json({}), {}, () => json(withService));
    await confirmButton();
    const rows = () => screen.getAllByRole("radio").map((r) => r.closest("label")?.textContent?.match(/£[\d.]+/)?.[0]);
    expect(rows()).toEqual(["£16.45", "£16.45"]);
    fireEvent.click(screen.getByRole("switch"));
    expect(rows()).toEqual(["£14.95", "£14.95"]);
    fireEvent.click(await confirmButton());
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls[0].body).toMatchObject({ expected_total: "14.95", service_included: false });
  });

  it.each([
    [true, "15.95", "3.03", "Guest sent £15.95 · bill is now £18.98 with service · £3.03 still due"],
    [false, "14.50", "2.75", "Guest sent £14.50 · bill is now £17.25 without service · £2.75 still due"],
  ])("adds up the claim on the guest's own service choice (%s), whatever staff choose", async (service_included, sent, due, text) => {
    const changed = bill("17.25", {
      currency: "GBP", service_charge_rate: "0.1", service_charge_amount: "1.73", amount_due_after_claim: due,
      claim: claim({ total: sent, service_included }),
    });
    open(json({}), {}, () => json(changed));
    await confirmButton();
    expect(screen.getByText(/^Guest sent/).textContent).toBe(text);
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.getByText(/^Guest sent/).textContent).toBe(text);
  });
});
