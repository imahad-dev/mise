// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatPrice } from "ui";
import { CartTotal } from "./CartTotal";

const method = (m: string, cls: string, rate: string, tax: string, total: string, included = false) => ({
  method: m, label: m, payment_class: cls, tax_rate: rate, tax_amount: tax, total, tax_included: included,
});
const answer = (methods: unknown[], rate = "0.0000", amount = "0.00") =>
  vi.fn(async () => new Response(JSON.stringify({ methods, service_charge_rate: rate, service_charge_amount: amount })));
const rows = () =>
  [...screen.getByTestId("cart-total").querySelectorAll("dt")].map((d) => [d.textContent, d.nextElementSibling?.textContent]);
const show = (currency: string, food: number, included: boolean) =>
  render(<CartTotal lang="en" currency={currency} food={food} pricesIncludeTax={included} />);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CartTotal", () => {
  it("shows both totals where cash and card carry different tax", async () => {
    const f = answer([
      method("cash", "standard", "0.16", "160.00", "1160.00"),
      method("card", "digital", "0.05", "50.00", "1050.00"),
      method("raast", "digital", "0.05", "50.00", "1050.00"),
    ]);
    vi.stubGlobal("fetch", f);
    show("PKR", 1000, false);
    await waitFor(() => expect(rows()).toHaveLength(3));
    const rs = (n: number) => formatPrice(n, "PKR", "en");
    expect(rows()).toEqual([
      ["Food", rs(1000)],
      ["Total with cash (16% tax)", rs(1160)],
      ["Total by card or app (5% tax)", rs(1050)],
    ]);
    expect(f).toHaveBeenCalledWith("/api/guest/cart-total?subtotal=1000.00");
  });

  it("adds the optional service, which starts on when paying, and says it can go", async () => {
    vi.stubGlobal("fetch", answer([method("cash", "standard", "0.20", "3.50", "21.00", true)], "0.1250", "2.63"));
    show("GBP", 21, true);
    await waitFor(() => expect(rows()).toEqual([["Food", "£21.00"], ["Service, optional (12.5%)", "£2.63"], ["Total", "£23.63"]]));
    expect(screen.getByText("You can take the service off when you pay.")).toBeTruthy();
    expect(screen.getByText("Prices include VAT.")).toBeTruthy();
  });

  it("is one line where nothing is added", async () => {
    vi.stubGlobal("fetch", answer([method("cash", "standard", "0.05", "1.00", "21.00", true)]));
    show("AED", 21, true);
    await waitFor(() => expect(rows()[0][0]).toBe("Total"));
    expect(rows()).toHaveLength(1);
  });

  it("never calls the food price the total while the server has not answered", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    show("PKR", 1000, false);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(rows().map((r) => r[0])).toEqual(["Food"]);
    expect(screen.getByText("Prices exclude sales tax, which is added to your bill.")).toBeTruthy();
  });

  it("drops an old cart's figures as soon as the cart changes", async () => {
    vi.stubGlobal("fetch", answer([method("cash", "standard", "0.05", "1.00", "21.00", true)]));
    const { rerender } = show("AED", 21, true);
    await waitFor(() => expect(rows()[0][0]).toBe("Total"));
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    rerender(<CartTotal lang="en" currency="AED" food={42} pricesIncludeTax />);
    expect(rows().map((r) => r[0])).toEqual(["Food"]);
  });
});
