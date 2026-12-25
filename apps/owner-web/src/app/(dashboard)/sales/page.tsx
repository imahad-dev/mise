"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Card, PageHeader, StatTile } from "ui";
import { MenuChart } from "../../../components/MenuChart";
import { RunChart } from "../../../components/RunChart";
import { SalesLine } from "../../../components/SalesLine";
import { ServiceReportCard, SummarySourceChip } from "../../../components/ServiceReportCard";
import { Tabs } from "../../../components/Tabs";
import {
  actionWords, bestSellers, exVat, forecastTable, impactText, money, perWeek, sharePct, testedText, type DailyBrief,
} from "../../../lib/analytics";
import { apiError } from "../../../lib/bill";
import { clock, dayText, paidWords, type TodaySales } from "../../../lib/today";
import { useVenue, type Venue } from "../../../lib/venue";

const TABS = { today: "Today", month: "Last 28 days" };
type Tab = keyof typeof TABS;
const RELOAD_MS = 60_000;
const REQUEST_LIMIT_MS = 15_000; // of /today only: the report may take longer the first time

const shortDay = (day: string) => dayText(day, { day: "numeric", month: "short" });

export default function SalesPage() {
  const { venue } = useVenue();
  const [tab, setTab] = useState<Tab>("today");
  const staff = venue?.role === "staff";
  return (
    <div className="space-y-6">
      <PageHeader title="Sales" actions={!staff && <Tabs label="Period" tabs={TABS} value={tab} onChange={setTab} />} />
      {staff && <Card>Only owners can see sales.</Card>}
      {venue && !staff && <VenueSales key={venue.slug} venue={venue} tab={tab} />}
    </div>
  );
}

/** One request that can be repeated: the last good answer stays, and only the newest request counts. */
function useLoad<T>(url: string, limitMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const newest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++newest.current;
    setBusy(true);
    let body: T | null = null;
    try {
      const res = await fetch(url, limitMs ? { signal: AbortSignal.timeout(limitMs) } : undefined);
      if (res.ok) body = (await res.json()) as T;
    } catch {
      // The page says that it failed.
    }
    if (mine !== newest.current) return;
    if (body) setData(body);
    setFailed(!body);
    setBusy(false);
  }, [url, limitMs]);
  return { data, failed, busy, load };
}

/** One venue's sales; another venue starts afresh. The two requests never wait for each other. */
function VenueSales({ venue, tab }: { venue: Venue; tab: Tab }) {
  const api = `/api/restaurants/${venue.slug}`;
  const { data: sales, failed: salesFailed, load: loadSales } = useLoad<TodaySales>(`${api}/today`, REQUEST_LIMIT_MS);
  const { data: brief, failed: briefFailed, busy: briefBusy, load: loadBrief } = useLoad<DailyBrief>(`${api}/ai/brief`);

  useEffect(() => {
    void loadSales();
    const timer = setInterval(loadSales, RELOAD_MS);
    return () => clearInterval(timer);
  }, [loadSales]);

  useEffect(() => {
    void loadBrief();
  }, [loadBrief]);

  const reload = async () => {
    await Promise.all([loadSales(), loadBrief()]);
  };
  const simulated = brief?.data_sources.simulated ?? 0;
  const report = brief && !briefFailed ? null : briefFailed && !briefBusy ? (
    <p role="status" className={brief ? "rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg" : ""}>
      Couldn&apos;t load the last 28 days{brief && " again. These figures are from before"}.{" "}
      <button type="button" className="btn-quiet" onClick={reload}>
        Try again
      </button>
    </p>
  ) : (
    <div role="status" className="space-y-3">
      <p className="text-ink-muted">Working out the last 28 days…</p>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-16 rounded-md bg-paper-2" />
      ))}
    </div>
  );

  return (
    <div role="tabpanel" aria-label={TABS[tab]} className="space-y-8">
      {(simulated > 0 || sales?.includes_simulated) && (
        <p role="status" className="rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
          {simulated > 0
            ? `Simulated data: ${simulated} of ${simulated + brief!.data_sources.live} orders in the last 28 days are demo orders, not real sales.`
            : "Simulated data: some of the bills counted for today or a usual day are demo bills, not real sales."}
        </p>
      )}
      {tab === "today" ? (
        <>
          <TodaySection sales={sales} failed={salesFailed} currency={venue.currency} />
          {report}
          {brief && <Suggestions brief={brief} />}
          <ServiceReportCard slug={venue.slug} />
        </>
      ) : (
        <>
          {report}
          {brief && <Month brief={brief} />}
        </>
      )}
      {/* Always there, so a run and its message outlive a look at the other tab. */}
      <div hidden={tab !== "month"}>
        <DemoData api={api} onDone={reload} />
      </div>
    </div>
  );
}

function TodaySection({ sales, failed, currency }: { sales: TodaySales | null; failed: boolean; currency: string }) {
  if (!sales) {
    return failed ? (
      <p role="status">Couldn&apos;t load today&apos;s sales. Trying again.</p>
    ) : (
      <div role="status" className="space-y-4">
        <span className="sr-only">Loading today&apos;s sales</span>
        <div className="h-10 w-44 rounded-md bg-paper-2" />
        <div className="h-[230px] rounded-md bg-paper-2 sm:h-[290px]" />
      </div>
    );
  }
  return (
    <section aria-label="Sales today" className="space-y-4">
      {failed && (
        <p role="status" className="rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
          Not updating. Last updated {clock(Date.parse(sales.server_time), sales.timezone)}
        </p>
      )}
      <div>
        <SalesLine sales={sales} currency={currency} />
      </div>
      <RunChart sales={sales} currency={currency} />
      <p className="text-[13px] text-ink-muted">
        Money paid today, {paidWords(sales)}. The last 28 days count a sale when it was
        ordered{sales.prices_include_tax ? ", excl. VAT" : ""}, so the two can differ.
      </p>
    </section>
  );
}

function Suggestions({ brief }: { brief: DailyBrief }) {
  const vat = brief.prices_include_tax;
  const best = bestSellers(brief.menu_engineering);
  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:gap-12">
      <section>
        <h2 className="mb-1 text-[17px]">Ways to earn more</h2>
        {best.length > 0 && (
          <p className="mb-3 text-[13px] text-ink-muted">What you sell a week is averaged over all 28 days, even if you opened more recently.</p>
        )}
        {brief.actions.length === 0 && <p className="text-ink-muted">Suggestions appear once there are sales to learn from.</p>}
        <ol>
          {brief.actions.map((a) => {
            const words = actionWords(a, brief.currency, vat);
            return (
              <li key={a.rank} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 border-t border-line pt-3">
                <div>
                  <h3 className="text-base">{words.title}</h3>
                  <p className="text-ink-muted">{words.why}</p>
                </div>
                {a.estimated_impact_per_week != null && (
                  <p className="text-right">
                    <span className={`narrow whitespace-nowrap text-[22px] leading-tight ${a.estimated_impact_per_week > 0 ? "text-good" : ""}`}>
                      {impactText(a.estimated_impact_per_week, brief.currency)}
                    </span>
                    <span className="block max-w-28 text-[13px] text-ink-muted sm:max-w-none">{exVat("a week, estimated", vat)}</span>
                  </p>
                )}
                <details className="col-span-2">
                  <summary className="w-fit cursor-pointer py-3 text-sm font-medium text-ink-muted hover:text-ink">How this was worked out</summary>
                  <p className="max-w-[70ch] pb-3 text-sm text-ink-muted">{words.how}</p>
                </details>
              </li>
            );
          })}
        </ol>
      </section>
      <section>
        <h2 className="mb-2 text-[17px]">Sold most, last 28 days</h2>
        {best.length === 0 ? (
          <p className="text-ink-muted">No sales in these 28 days.</p>
        ) : (
          <table aria-label="Sold most, last 28 days" className="w-full">
            <thead>
              <tr className="align-bottom text-[13px] text-ink-muted">
                <th scope="col" className="py-2 text-left font-medium">Dish</th>
                <th scope="col" className="whitespace-nowrap py-2 pl-3 text-right font-medium">A week</th>
                <th scope="col" className="py-2 pl-3 text-right font-medium">{exVat("You keep on each", vat)}</th>
              </tr>
            </thead>
            <tbody>
              {best.map((d) => (
                <tr key={d.id} className="border-t border-line">
                  <th scope="row" className="py-3 pr-2 text-left font-normal">{d.name}</th>
                  <td className="narrow whitespace-nowrap py-3 pl-3 text-right">{perWeek(d.weekly)}</td>
                  <td className="narrow whitespace-nowrap py-3 pl-3 text-right">{money(d.margin, brief.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Month({ brief }: { brief: DailyBrief }) {
  const vat = brief.prices_include_tax;
  const cash = (n: number) => money(n, brief.currency);
  const mix = brief.payment_mix;
  return (
    <>
      <p className="max-w-[75ch] text-ink-muted">
        Sales by when they were ordered{vat ? ", excl. VAT" : ""}, {shortDay(brief.window_start)} to {shortDay(brief.window_end)}. The Today tab
        counts money when it is paid{vat ? ", incl. VAT" : ""}.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatTile label={exVat("Revenue", vat)} value={cash(brief.kpis.revenue)} sub={`${brief.kpis.orders} orders`} />
        <StatTile label={exVat("Average order value", vat)} value={cash(brief.kpis.aov)} />
        <StatTile label={exVat("What you keep after ingredients", vat)} value={cash(brief.kpis.contribution_margin)} sub={`${brief.kpis.margin_pct}% of revenue`} />
        {Number(brief.service_charge_collected) > 0 && (
          <StatTile
            label="Service charge collected (for staff)"
            value={cash(Number(brief.service_charge_collected))}
            sub="Counted when paid. Not revenue. UK law: staff receive all of it."
          />
        )}
        {brief.extras.top.length > 0 && (
          <StatTile
            label={exVat("Extras sales", vat)}
            value={cash(brief.extras.sales)}
            sub={`Added to ${brief.extras.attach_rate_pct}% of dishes ordered. Top: ${brief.extras.top.map((t) => `${t.label} (${t.count})`).join(", ")}`}
          />
        )}
      </div>

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-[17px]">Summary, {dayText(brief.date)}</h2>
          <SummarySourceChip source={brief.summary_source} />
        </div>
        <p className="max-w-[75ch]">{brief.summary}</p>
        <p className="mt-1 text-[13px] text-ink-muted">The AI that writes the summary never produces a figure.</p>
      </section>

      <section>
        <h2 className="mb-1 text-[17px]">How each dish does</h2>
        {brief.menu_engineering.length ? (
          <>
            <p className="mb-3 max-w-[75ch] text-ink-muted">
              The dashed lines are your typical dish: {brief.thresholds.median_units} sold in the 28 days, and{" "}
              {exVat(cash(brief.thresholds.median_unit_margin), vat)} kept on each after ingredients. Well means on or above those lines, little means below.
            </p>
            <MenuChart brief={brief} />
          </>
        ) : (
          <p className="text-ink-muted">No sales in these 28 days.</p>
        )}
      </section>

      {brief.tax_split_by_method && (
        <section className="space-y-3">
          <div>
            <h2 className="mb-1 text-[17px]">Payments and tax</h2>
            <p className="max-w-[75ch] text-ink-muted">
              Bills paid in these 28 days. Digital is card, mobile wallet or QR; standard is cash or bank transfer.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <StatTile
              label="Digital share of revenue"
              value={sharePct(mix.revenue_share.digital)}
              sub={`${mix.bills.digital} of ${mix.bills.digital + mix.bills.standard} bills`}
            />
            <StatTile label="Tax saved by digital payments" value={cash(Number(mix.digital_tax_saving))} sub="Versus the standard rate on the same bills" />
          </div>
          {mix.tax_by_rate.length ? (
            <table className="w-full max-w-md">
              <thead>
                <tr className="text-[13px] text-ink-muted">
                  <th scope="col" className="py-2 text-left font-medium">Tax rate</th>
                  <th scope="col" className="py-2 text-right font-medium">Tax collected</th>
                </tr>
              </thead>
              <tbody>
                {mix.tax_by_rate.map((r) => (
                  <tr key={r.rate} className="border-t border-line">
                    <td className="narrow py-2">{sharePct(Number(r.rate))}</td>
                    <td className="narrow py-2 text-right">{cash(Number(r.tax))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-ink-muted">No bills paid in these 28 days.</p>
          )}
        </section>
      )}

      {/* Not revenue: handouts are free and the chai sold already counts as a normal sale. */}
      <p>
        Shared chai this week: {brief.pay_forward.bought} bought, {brief.pay_forward.given} given
      </p>

      <Forecast forecast={brief.forecast} />
    </>
  );
}

function Forecast({ forecast }: { forecast: DailyBrief["forecast"] }) {
  const [daypart, setDaypart] = useState<"lunch" | "dinner">("dinner");
  const table = forecastTable(forecast.points, daypart);
  return (
    <section className="space-y-3">
      <div>
        <h2 className="mb-1 text-[17px]">What next week may bring</h2>
        <p className="max-w-[75ch] text-ink-muted">
          Estimated number of each dish sold, for the ten that may sell most. The small figures are the likely range, meant to hold 8 times in 10.
          Promotions are not counted. {testedText(forecast)}
        </p>
      </div>
      <div className="flex gap-2" role="group" aria-label="Part of the day">
        {/* API values stay lunch/dinner; analytics splits the day at 18:00. */}
        {([
          ["lunch", "Daytime"],
          ["dinner", "Evening"],
        ] as const).map(([d, label]) => (
          <button key={d} type="button" aria-pressed={daypart === d} onClick={() => setDaypart(d)} className={daypart === d ? "btn-primary" : "btn-ghost"}>
            {label}
          </button>
        ))}
      </div>
      {table.rows.length ? (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Forecast by day">
          <table className="w-full">
            <thead>
              <tr className="text-[13px] text-ink-muted">
                <th scope="col" className="sticky left-0 bg-paper py-2 pr-3 text-left font-medium">Dish</th>
                {table.dates.map((d) => (
                  <th scope="col" key={d} className="whitespace-nowrap px-2 py-2 text-right font-medium">
                    {dayText(d, { weekday: "short", day: "numeric" })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r) => (
                <tr key={r.itemId} className="border-t border-line">
                  <th scope="row" className="sticky left-0 max-w-36 bg-paper py-2 pr-3 text-left font-normal sm:max-w-none">{r.name}</th>
                  {r.cells.map((c, i) => (
                    <td key={i} className="narrow px-2 py-2 text-right">
                      {c ? (
                        <>
                          <span className="block">{c.forecast.toFixed(1)}</span>
                          <span className="block whitespace-nowrap text-[13px] text-ink-muted">
                            {c.lo.toFixed(0)}–{c.hi.toFixed(0)}
                          </span>
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-ink-muted">No forecast yet.</p>
      )}
    </section>
  );
}

/** Demo mode only: replaces the venue's simulated orders. */
function DemoData({ api, onDone }: { api: string; onDone: () => Promise<void> }) {
  const [demoMode, setDemoMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDemoMode(Boolean(d?.demo_mode)))
      .catch(() => setDemoMode(false));
  }, []);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${api}/demo/simulate-orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: 56 }),
      });
      if (res.ok) await onDone();
      else setError(`Couldn't generate demo data. ${await apiError(res)}`);
    } catch {
      setError("Couldn't generate demo data. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!demoMode) return null;
  return (
    <div className="space-y-2">
      <button type="button" onClick={generate} disabled={busy} className="btn-ghost">
        {busy ? "Generating…" : "Generate demo data"}
      </button>
      {error && (
        <p role="alert" className="text-danger-fg">
          {error}
        </p>
      )}
    </div>
  );
}
