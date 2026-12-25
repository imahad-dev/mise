"use client";

import React, { useEffect, useState } from "react";
import { PageHeader } from "ui";
import { SummarySourceChip } from "../../../components/ServiceReportCard";
import { exVat, impactText, money, type DataSources } from "../../../lib/analytics";
import { dayText } from "../../../lib/today";
import { useSlugRef, useVenue } from "../../../lib/venue";

type Scenario = "price_change" | "promotion" | "demand_surge";

interface Totals {
  revenue: number;
  margin: number;
}

interface WhatIfResult {
  scenario: Scenario;
  currency: string;
  item: string | null;
  window_start: string;
  window_end: string;
  data_sources: DataSources;
  baseline: Totals;
  result: Totals;
  delta: Totals;
  assumptions: string[];
  explanation: string;
  explanation_source: "llm" | "template";
}

interface MenuOption {
  id: string;
  name: string;
}

const SCENARIOS: { id: Scenario; label: string; desc: string }[] = [
  { id: "price_change", label: "Price change", desc: "Change the price of one dish. Guests buy less when it goes up." },
  { id: "promotion", label: "Promotion", desc: "Take a discount off one dish. Guests buy more of it." },
  { id: "demand_surge", label: "Busier than usual", desc: "Sell more, or less, of every dish." },
];

const shortDay = (day: string) => dayText(day, { day: "numeric", month: "short" });
const LABEL = "block space-y-1 text-[13px] text-ink-muted";

export default function WhatIfPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const slugRef = useSlugRef(slug);
  const [items, setItems] = useState<MenuOption[]>([]);
  const [scenario, setScenario] = useState<Scenario>("price_change");
  const [itemId, setItemId] = useState("");
  const [changePct, setChangePct] = useState("5");
  const [discountPct, setDiscountPct] = useState("20");
  const [multiplier, setMultiplier] = useState("1.3");
  const [elasticity, setElasticity] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WhatIfResult | null>(null);
  // Menu prices include VAT here: the what-if figures are net of it (the API excludes it).
  const [vat, setVat] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    setItems([]);
    setItemId("");
    setResult(null);
    setError(null);
    setVat(false);
    let cancelled = false;
    fetch(`/api/restaurants/${slug}/settings`)
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { tax_rule: { pricing: string } | null } | null) => {
        if (!cancelled) setVat(s?.tax_rule?.pricing === "included");
      })
      .catch(() => undefined);
    fetch(`/api/restaurants/${slug}/menu-items`)
      .then((r) => (r.ok ? r.json() : []))
      .then(
        (data: { id: string; translations: { language: string; name: string }[] }[]) => {
          const opts = data.map((m) => ({
            id: m.id,
            name: (m.translations.find((t) => t.language === "en") ?? m.translations[0])?.name ?? m.id,
          }));
          if (cancelled) return;
          setItems(opts);
          if (opts.length) setItemId(opts[0].id);
        },
      )
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setLoading(true);
    setError(null);
    const body: Record<string, unknown> = { scenario };
    if (scenario !== "demand_surge") body.item_id = itemId;
    if (scenario === "price_change") body.change_pct = Number(changePct);
    if (scenario === "promotion") body.discount_pct = Number(discountPct);
    if (scenario === "demand_surge") body.multiplier = Number(multiplier);
    if (scenario !== "demand_surge" && elasticity.trim()) body.elasticity = Number(elasticity);
    try {
      const res = await fetch(`/api/restaurants/${slug}/ai/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        throw new Error(
          typeof detail?.detail === "string" ? detail.detail : `Couldn't work this out (${res.status}). Try again.`,
        );
      }
      const data: WhatIfResult = await res.json();
      if (slugRef.current === slug) setResult(data);
    } catch (err: unknown) {
      // fetch rejects with a TypeError when there is no answer at all.
      if (slugRef.current === slug) setError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Network error. Try again.");
    } finally {
      setLoading(false);
    }
  };

  const cash = (n: number) => money(n, result?.currency ?? "");

  return (
    <div className="space-y-8">
      <div>
        <PageHeader title="What-if" subtitle="See what a change might do to a normal week. Based on the last 28 days of sales." />
        <p className="mt-1 max-w-[75ch] text-[13px] text-ink-muted">
          Only menu prices change; extras stay as they are. The AI may explain the result, but it never produces a figure.
        </p>
      </div>

      <form onSubmit={submit} className="max-w-4xl space-y-5">
        <fieldset className="grid gap-3 md:grid-cols-3">
          <legend className="mb-2 text-[17px] font-[650]">What changes</legend>
          {SCENARIOS.map((s) => (
            <label
              key={s.id}
              className={`flex cursor-pointer gap-3 rounded-[5px] border p-3 ${
                scenario === s.id ? "border-terracotta bg-paper-2" : "border-field"
              }`}
            >
              <input
                type="radio"
                name="scenario"
                value={s.id}
                aria-labelledby={`${s.id}-name`}
                aria-describedby={`${s.id}-desc`}
                checked={scenario === s.id}
                onChange={() => setScenario(s.id)}
                className="mt-0.5 size-5 shrink-0 accent-terracotta"
              />
              <span>
                <span id={`${s.id}-name`} className="block font-semibold">{s.label}</span>
                <span id={`${s.id}-desc`} className="block text-[13px] text-ink-muted">{s.desc}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="grid items-end gap-4 sm:grid-cols-2">
          {scenario !== "demand_surge" && (
            <label className={LABEL}>
              <span className="block">Dish</span>
              <select className="field" value={itemId} onChange={(e) => setItemId(e.target.value)} required>
                {!items.length && <option value="">No dishes to choose from</option>}
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {scenario === "price_change" && (
            <label className={LABEL}>
              <span className="block">Price change (%)</span>
              <input className="field" type="number" step="0.5" min={-90} max={100} value={changePct}
                onChange={(e) => setChangePct(e.target.value)} required />
            </label>
          )}
          {scenario === "promotion" && (
            <label className={LABEL}>
              <span className="block">Discount (%)</span>
              <input className="field" type="number" step="1" min={1} max={90} value={discountPct}
                onChange={(e) => setDiscountPct(e.target.value)} required />
            </label>
          )}
          {scenario === "demand_surge" && (
            <label className={LABEL}>
              <span className="block">How many times busier (1.2 is 20% more)</span>
              <input className="field" type="number" step="0.05" min={0.1} max={5} value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)} required />
            </label>
          )}
        </div>

        {scenario !== "demand_surge" && (
          <details>
            <summary className="w-fit cursor-pointer py-3 text-sm font-medium text-ink-muted hover:text-ink">More options</summary>
            <label className={`${LABEL} max-w-sm`}>
              <span className="block">How strongly guests react to price (optional)</span>
              <input className="field" type="number" step="0.1" min={-10} max={0} value={elasticity}
                aria-describedby="reaction-help"
                placeholder={scenario === "price_change" ? "-0.8 (default)" : "-2.0 (default)"}
                // Inside a closed section the browser would refuse the form without showing why.
                onInvalid={(e) => { e.currentTarget.closest("details")!.open = true; }}
                onChange={(e) => setElasticity(e.target.value)} />
            </label>
            <p id="reaction-help" className="mt-1 text-[13px] text-ink-muted">
              -0.8 means that for each 1% a price goes up, 0.8% fewer are sold.
            </p>
          </details>
        )}

        <button type="submit" disabled={loading} className="btn-primary">
          {loading ? "Calculating…" : "Calculate"}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
          {error}
        </p>
      )}

      {result && !loading && (
        <div className="space-y-8">
          {result.data_sources.simulated > 0 && (
            <p role="status" className="rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
              {`Simulated data: ${result.data_sources.simulated} of ${result.data_sources.simulated + result.data_sources.live} orders from ${shortDay(result.window_start)} to ${shortDay(result.window_end)} are demo orders, not real sales.`}
            </p>
          )}

          <section className="max-w-4xl">
            <h2 id="whatif-result" className="mb-2 text-[17px]">Estimated result for a week</h2>
            <table aria-labelledby="whatif-result" className="w-full">
              <thead>
                <tr className="align-bottom text-[13px] text-ink-muted">
                  <td />
                  <th scope="col" className="py-2 pl-2 text-right font-medium sm:pl-3">A normal week</th>
                  <th scope="col" className="py-2 pl-2 text-right font-medium sm:pl-3">With this change, estimated</th>
                  <th scope="col" className="py-2 pl-2 text-right font-medium sm:pl-3">The difference, estimated</th>
                </tr>
              </thead>
              <tbody>
                {([
                  ["revenue", "Revenue"],
                  ["margin", "What you keep after ingredients"],
                ] as const).map(([key, label]) => (
                  <tr key={key} className="border-t border-line">
                    <th scope="row" className="py-3 text-left font-normal">{exVat(label, vat)}</th>
                    <td className="narrow whitespace-nowrap py-3 pl-2 text-right sm:pl-3">{cash(result.baseline[key])}</td>
                    <td className="narrow whitespace-nowrap py-3 pl-2 text-right sm:pl-3">{cash(result.result[key])}</td>
                    <td className={`narrow whitespace-nowrap py-3 pl-2 text-right sm:pl-3 sm:text-[22px] sm:leading-tight ${result.delta[key] > 0 ? "text-good" : ""}`}>
                      {impactText(result.delta[key], result.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-[17px]">In short</h2>
              <SummarySourceChip source={result.explanation_source} />
            </div>
            <p className="max-w-[75ch]">{result.explanation}</p>
          </section>

          <section>
            <h2 className="mb-2 text-[17px]">What this assumes</h2>
            <ul className="max-w-[75ch] list-disc space-y-1 pl-5 text-ink-muted">
              {result.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
              {vat && <li>Prices and money here exclude VAT. Your menu prices include it.</li>}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
