"use client";

import React, { useEffect, useState } from "react";
import { formatPrice } from "ui";
import { getDictionary } from "../i18n";
import { cartTotals, menuTaxNote, payTotal, percent, serviceLine, type CartCost } from "../lib/pay";

/**
 * The full cost before ordering: food, optional service, tax and total. The server works out tax and
 * service by the bill's own rules; until it answers, the food total stands with the tax note.
 */
export function CartTotal({ lang, currency, food, pricesIncludeTax }: { lang: string; currency: string; food: number; pricesIncludeTax: boolean }) {
  const dict = getDictionary(lang);
  const subtotal = food.toFixed(2);
  const [answer, setAnswer] = useState<{ subtotal: string; cost: CartCost } | null>(null);

  useEffect(() => {
    let stale = false;
    fetch(`/api/guest/cart-total?subtotal=${subtotal}`)
      .then(async (r) => {
        if (!r.ok) return;
        const cost = (await r.json()) as CartCost;
        if (!stale) setAnswer({ subtotal, cost });
      })
      .catch(() => {}); // the food total and the tax note stay
    return () => {
      stale = true;
    };
  }, [subtotal]);

  const cost = answer?.subtotal === subtotal ? answer.cost : null; // never an old cart's figures
  const money = (n: number) => formatPrice(n, currency, lang);
  const totals = cost ? cartTotals(cost) : [];
  const service = cost && Number(cost.service_charge_amount) > 0 ? cost : null;
  const tax = totals.length === 1 && !totals[0].tax_included && Number(totals[0].tax_amount) > 0 ? totals[0] : null;
  const row = (label: string, amount: number, strong = false) => (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? "text-base font-semibold text-ink" : "text-sm text-ink-muted"}`}>
      <dt>{label}</dt>
      <dd className={`figure ${strong ? "text-lg" : ""}`}>{money(amount)}</dd>
    </div>
  );

  return (
    <div data-testid="cart-total" className="space-y-1">
      <dl className="space-y-1">
        {(totals.length !== 1 || service || tax) && row(dict.cart.food, food, totals.length === 0)}
        {service && row(serviceLine(service.service_charge_rate, dict.cart.service, lang), Number(service.service_charge_amount))}
        {tax && row(dict.cart.tax.replace("{rate}", percent(tax.tax_rate, lang)), Number(tax.tax_amount))}
        {totals.map((m) => (
          <React.Fragment key={m.method}>
            {row(
              totals.length === 1
                ? dict.ui.total
                : dict.cart[m.payment_class === "digital" ? "digital" : "cash"].replace("{rate}", percent(m.tax_rate, lang)),
              payTotal(m, service?.service_charge_amount ?? "0", true),
              true,
            )}
          </React.Fragment>
        ))}
      </dl>
      {service && <p className="text-sm text-ink-muted">{dict.cart.serviceNote}</p>}
      {(pricesIncludeTax || totals.length === 0) && (
        <p className="text-sm text-ink-muted">{menuTaxNote(pricesIncludeTax, dict)}</p>
      )}
    </div>
  );
}
