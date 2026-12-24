// Types and pure helpers for the analytics brief and what-if pages.
import { formatPrice } from "ui";
import { dayText } from "./today";

export type MenuClass = "star" | "plowhorse" | "puzzle" | "dog";

export interface MenuEngineeringItem {
  item_id: string;
  /** Set on a portion/size row: one row per (dish, option). */
  option_id: string | null;
  name: string;
  units: number;
  weekly_units: number;
  revenue: number;
  unit_margin: number;
  contribution: number;
  menu_class: MenuClass;
}

export interface ForecastPoint {
  date: string;
  item_id: string;
  name: string;
  daypart: "lunch" | "dinner";
  forecast: number;
  lo: number;
  hi: number;
}

export interface BacktestMetric {
  method: string;
  wape: number | null;
  mae: number | null;
  n_points: number;
}

export interface BriefAction {
  rank: number;
  type: "promote_puzzle" | "reprice_plowhorse" | "review_dog" | "prep_target";
  item_id: string | null;
  option_id: string | null;
  item: string;
  title: string;
  evidence: Record<string, number | string>;
  estimated_impact_per_week: number | null;
  formula: string;
}

export interface DataSources {
  live: number;
  simulated: number;
}

/** Decimal amounts arrive as strings ("240.00"). Standard = cash, bank transfer. */
export interface PaymentMix {
  bills: { standard: number; digital: number };
  revenue_share: { standard: number; digital: number };
  digital_revenue_pct: number;
  tax_by_rate: { rate: string; tax: string }[];
  digital_tax_saving: string;
}

export interface DailyBrief {
  date: string;
  currency: string;
  window_start: string;
  window_end: string;
  data_sources: DataSources;
  kpis: {
    orders: number;
    revenue: number;
    aov: number;
    contribution_margin: number;
    margin_pct: number;
  };
  menu_engineering: MenuEngineeringItem[];
  thresholds: { median_units: number; median_unit_margin: number };
  payment_mix: PaymentMix;
  /** Menu prices include VAT: revenue, margins and prices here exclude it. */
  prices_include_tax: boolean;
  /** Tax differs by payment method (Pakistan): the payments-and-tax card applies. */
  tax_split_by_method: boolean;
  /** Optional service charge on settled bills; for staff, not revenue. Decimal string. */
  service_charge_collected: string;
  /** Dish extras: share of order lines with one, their sales, and the most added. */
  extras: { attach_rate_pct: number; sales: number; top: { label: string; count: number }[] };
  /** Pay-it-forward chai over the last 7 days; not revenue. */
  pay_forward: { bought: number; given: number };
  forecast: {
    method: string | null;
    model_name: string | null;
    history_days: number;
    low_confidence: boolean;
    backtest: BacktestMetric[];
    points: ForecastPoint[];
  };
  actions: BriefAction[];
  summary: string;
  summary_source: "llm" | "template";
}

/** Text colours; the chart's dots take them as currentColor. */
export const CLASS_COLORS: Record<MenuClass, string> = {
  star: "text-good",
  plowhorse: "text-ink-muted",
  puzzle: "text-terracotta",
  dog: "text-field",
};

export const CLASS_WORDS: Record<MenuClass, string> = {
  star: "Sells well, earns well",
  plowhorse: "Sells well, earns little",
  puzzle: "Earns well, sells little",
  dog: "Sells little, earns little",
};

/** As the menu chart has them: top left, top right, bottom left, bottom right. */
export const CHART_GROUPS: MenuClass[] = ["puzzle", "star", "dog", "plowhorse"];

/** "Revenue (excl. VAT)" where menu prices include VAT: these figures are net of it. */
export const exVat = (label: string, pricesIncludeTax: boolean) => (pricesIncludeTax ? `${label} (excl. VAT)` : label);

export function money(v: number, currency: string): string {
  return formatPrice(v, currency);
}

/** 0.6667 -> "66.7%" */
export function sharePct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

/** How the forecast did on weeks already past. Never claims a test that was not done. */
export function testedText(f: DailyBrief["forecast"]): string {
  if (f.low_confidence || !f.backtest.length) return `Too little history to test (${f.history_days} days).`;
  const off = (method: string | null) => f.backtest.find((b) => b.method === method)?.wape ?? null;
  const mine = off(f.method);
  if (mine === null) return "Could not be tested: nothing sold in the test weeks.";
  const pct = (wape: number) => `${Math.round(wape * 100)}%`;
  const naive = f.method === "seasonal_naive" ? null : off("seasonal_naive");
  return `Tested on past weeks: off by about ${pct(mine)}.${naive === null ? "" : ` Repeating the week before was off by about ${pct(naive)}.`}`;
}

/** "Karahi — 1 kg" reads "Karahi (1 kg)" inside a sentence. Only a size row has an option. */
export const dishName = (name: string, optionId: string | null) => (optionId ? name.replace(/ — ([^—]+)$/, " ($1)") : name);

/** Weekly averages are quarters (28 days / 4), too fine to read. */
export const perWeek = (n: number) => (Number.isInteger(n) ? `${n}` : `about ${n >= 10 ? Math.round(n) : n.toFixed(1)}`);

// Mirrors REPRICE_PCT in services/api/src/services/brief.py; "4% fewer" below is its elasticity of -0.8.
const REPRICE = 1.05;

/** A suggestion in an owner's words. Every number comes from the server's evidence. */
export function actionWords(a: BriefAction, currency: string, pricesIncludeTax: boolean): { title: string; why: string; how: string } {
  const dish = dishName(a.item, a.option_id);
  const n = (key: string) => Number(a.evidence[key]);
  const net = (v: number) => exVat(money(v, currency), pricesIncludeTax);
  const kept = (v: number) => `${v < 0 ? "lose" : "keep"} ${net(Math.abs(v))}`;
  const week = perWeek(n("weekly_units"));
  switch (a.type) {
    case "promote_puzzle":
      return {
        title: `Put ${dish} where guests see it first`,
        why: `You ${kept(n("unit_margin"))} on each one, but sell only ${week} a week.`,
        how: `Estimated as if a fifth more sold each week. Your typical dish sold ${n("median_units")} in the 28 days.`,
      };
    case "reprice_plowhorse": {
      const [from, to] = [n("price"), n("price") * REPRICE].map((v) => money(v, currency));
      const shown = (text: string) => Number(text.replace(/[^\d.]/g, ""));
      const reads5 = Math.round((shown(to) / shown(from) - 1) * 100) === 5; // whole rupees can round it away
      return {
        // Where menu prices include VAT the evidence is net of it: a price no guest ever sees.
        title: pricesIncludeTax || !reads5 ? `Raise the price of ${dish} by 5%` : `Raise ${dish} from ${from} to ${to}`,
        why: `You sell ${week} a week, but each one has earned you less than your typical dish.`,
        how:
          "Estimated with a price 5% higher and 4% fewer sold. " +
          `It sells for ${net(n("price"))} and its ingredients cost ${money(n("unit_cost"), currency)}; on a typical dish you ${kept(n("median_unit_margin"))}.`,
      };
    }
    case "review_dog":
      return {
        title: `Rework, reprice or replace ${dish}`,
        why: `You sell only ${week} a week, and ${kept(n("unit_margin"))} on each one.`,
        how: `Estimated as if those sales went to a typical dish instead, where you ${kept(n("median_unit_margin"))}.`,
      };
    case "prep_target": {
      const day = /\d{4}-\d{2}-\d{2}/.exec(a.title)?.[0];
      // {"Naan forecast / prep": "15.2 / 26"}
      const dishes = Object.entries(a.evidence).map(([key, v]) => [key.replace(/ forecast \/ prep$/, ""), ...String(v).split(" / ")]);
      return {
        title: day ? `Get ready for ${dayText(day)}` : "Get ready",
        why: `Have enough for an estimated ${dishes.map(([name, , prep]) => `${prep} ${name}`).join(", ")}.`,
        how: `Estimated sales: ${dishes.map(([name, sales]) => `${sales} ${name}`).join(", ")}. The amounts to have ready are the top of the likely range, rounded up.`,
      };
    }
  }
}

/** "+Rs 101", "-Rs 101", or plain zero. */
export function impactText(v: number, currency: string): string {
  const amount = money(Math.abs(v), currency);
  return /[1-9]/.test(amount) ? `${v > 0 ? "+" : "-"}${amount}` : amount;
}

/** Whole dishes by units sold: the sizes of one dish count together. */
export function bestSellers(items: MenuEngineeringItem[], count = 5): { id: string; name: string; weekly: number; margin: number }[] {
  const dishes = new Map<string, { name: string; units: number; weekly: number; kept: number }>();
  for (const i of items) {
    const d = dishes.get(i.item_id) ?? { name: i.option_id ? i.name.replace(/ — [^—]+$/, "") : i.name, units: 0, weekly: 0, kept: 0 };
    d.units += i.units;
    d.weekly += i.weekly_units;
    d.kept += i.contribution;
    dishes.set(i.item_id, d);
  }
  return [...dishes]
    .sort(([, a], [, b]) => b.units - a.units)
    .slice(0, count)
    .map(([id, d]) => ({ id, name: d.name, weekly: d.weekly, margin: d.kept / d.units }));
}

export interface QuadrantPoint {
  item: MenuEngineeringItem;
  x: number;
  y: number;
}

/** Map items to SVG coordinates: x = units sold, y = unit margin (higher is up). */
export function quadrantLayout(
  items: MenuEngineeringItem[],
  thresholds: { median_units: number; median_unit_margin: number },
  width: number,
  height: number,
  pad: number,
): { points: QuadrantPoint[]; medianX: number; medianY: number } {
  const maxUnits = Math.max(1, thresholds.median_units, ...items.map((i) => i.units));
  const margins = items.map((i) => i.unit_margin);
  const minM = Math.min(0, thresholds.median_unit_margin, ...margins);
  const maxM = Math.max(minM + 1, thresholds.median_unit_margin, ...margins);
  const sx = (u: number) => pad + (u / maxUnits) * (width - 2 * pad);
  const sy = (m: number) => height - pad - ((m - minM) / (maxM - minM)) * (height - 2 * pad);
  return {
    points: items.map((item) => ({ item, x: sx(item.units), y: sy(item.unit_margin) })),
    medianX: sx(thresholds.median_units),
    medianY: sy(thresholds.median_unit_margin),
  };
}

export interface DotName {
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
}

/** Names beside the dots, most sold first, wherever one fits without touching a dot or another name. */
export function placeNames(points: QuadrantPoint[], left: number, right: number): DotName[] {
  const taken = points.map((p) => ({ l: p.x - 6, r: p.x + 6, t: p.y - 6, b: p.y + 6 }));
  const names: DotName[] = [];
  for (const p of points) {
    const text = dishName(p.item.name, p.item.option_id);
    const width = text.length * 6.5; // 12px Archivo
    for (const anchor of ["start", "end"] as const) {
      const x = anchor === "start" ? p.x + 10 : p.x - 10;
      const l = anchor === "start" ? x : x - width;
      const box = { l, r: l + width, t: p.y - 7, b: p.y + 7 };
      if (box.l < left || box.r > right || taken.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t)) continue;
      taken.push(box);
      names.push({ text, x, y: p.y + 4, anchor });
      break;
    }
  }
  return names;
}

export interface ForecastRow {
  itemId: string;
  name: string;
  total: number;
  cells: (ForecastPoint | null)[];
}

/** Rows of the top items (by 7-day total) for one daypart, one cell per forecast date. */
export function forecastTable(
  points: ForecastPoint[],
  daypart: "lunch" | "dinner",
  limit = 10,
): { dates: string[]; rows: ForecastRow[] } {
  const selected = points.filter((p) => p.daypart === daypart);
  const dates = [...new Set(selected.map((p) => p.date))].sort();
  const byItem = new Map<string, ForecastRow>();
  for (const p of selected) {
    const row =
      byItem.get(p.item_id) ??
      { itemId: p.item_id, name: p.name, total: 0, cells: dates.map(() => null) };
    row.cells[dates.indexOf(p.date)] = p;
    row.total += p.forecast;
    byItem.set(p.item_id, row);
  }
  const rows = [...byItem.values()].sort((a, b) => b.total - a.total).slice(0, limit);
  return { dates, rows };
}
