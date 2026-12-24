import { describe, expect, it } from "vitest";
import { formatPrice } from "ui";
import {
  CLASS_WORDS,
  actionWords,
  bestSellers,
  exVat,
  impactText,
  money,
  forecastTable,
  placeNames,
  quadrantLayout,
  sharePct,
  testedText,
  type BriefAction,
  type DailyBrief,
  type ForecastPoint,
  type MenuEngineeringItem,
} from "./analytics";

const item = (id: string, units: number, margin: number): MenuEngineeringItem => ({
  item_id: id,
  option_id: null,
  name: id,
  units,
  weekly_units: units / 4,
  revenue: 0,
  unit_margin: margin,
  contribution: 0,
  menu_class: "star",
});

describe("quadrantLayout", () => {
  it("places high-unit items right and high-margin items up", () => {
    const { points, medianX, medianY } = quadrantLayout(
      [item("a", 100, 10), item("b", 0, 0)],
      { median_units: 50, median_unit_margin: 5 },
      200,
      100,
      10,
    );
    expect(points[0].x).toBe(190);
    expect(points[1].x).toBe(10);
    expect(points[0].y).toBe(10); // top
    expect(points[1].y).toBe(90); // bottom
    expect(medianX).toBe(100);
    expect(medianY).toBe(50);
  });
});

describe("forecastTable", () => {
  const p = (id: string, date: string, daypart: "lunch" | "dinner", forecast: number) =>
    ({ item_id: id, name: id, date, daypart, forecast, lo: 0, hi: forecast + 1 }) as ForecastPoint;

  it("keeps one daypart, sorts items by total and aligns cells by date", () => {
    const { dates, rows } = forecastTable(
      [
        p("a", "2026-10-21", "dinner", 1),
        p("b", "2026-10-21", "dinner", 5),
        p("b", "2026-10-22", "dinner", 5),
        p("a", "2026-10-22", "lunch", 99),
      ],
      "dinner",
    );
    expect(dates).toEqual(["2026-10-21", "2026-10-22"]);
    expect(rows.map((r) => r.itemId)).toEqual(["b", "a"]);
    expect(rows[1].cells[1]).toBeNull();
  });
});

describe("formatting", () => {
  it("formats money and shares", () => {
    expect(money(1234.5, "PKR")).toBe(formatPrice(1234.5, "PKR"));
    expect(sharePct(0.6667)).toBe("66.7%");
    expect(sharePct(0)).toBe("0.0%");
  });
});

describe("exVat", () => {
  it("marks figures that exclude VAT only where menu prices include it", () => {
    expect(exVat("Revenue", true)).toBe("Revenue (excl. VAT)");
    expect(exVat("Revenue", false)).toBe("Revenue");
  });
});

/** ICU puts a no-break space after some currency codes. */
const plain = (s: string) => s.replace(/\s/g, " ");

describe("plain words for suggestions", () => {
  const base: BriefAction = {
    rank: 1, type: "promote_puzzle", item_id: "i", option_id: null, item: "Naan", title: "", formula: "", evidence: {}, estimated_impact_per_week: 101,
  };
  const words = (over: Partial<BriefAction>, currency = "PKR", vat = false) => {
    const w = actionWords({ ...base, ...over }, currency, vat);
    return { title: plain(w.title), why: plain(w.why), how: plain(w.how) };
  };

  it("says what to do, why, and how it was worked out", () => {
    expect(words({ evidence: { weekly_units: 13, unit_margin: 2430, median_units: 94 } })).toEqual({
      title: "Put Naan where guests see it first",
      why: "You keep Rs 2,430 on each one, but sell only 13 a week.",
      how: "Estimated as if a fifth more sold each week. Your typical dish sold 94 in the 28 days.",
    });
    expect(words({ type: "reprice_plowhorse", evidence: { weekly_units: 120, price: 60, unit_cost: 9, median_unit_margin: 370 } })).toEqual({
      title: "Raise Naan from Rs 60 to Rs 63",
      why: "You sell 120 a week, but each one has earned you less than your typical dish.",
      how: "Estimated with a price 5% higher and 4% fewer sold. It sells for Rs 60 and its ingredients cost Rs 9; on a typical dish you keep Rs 370.",
    });
    expect(words({ type: "review_dog", evidence: { weekly_units: 4, unit_margin: 20, median_unit_margin: 370 } })).toEqual({
      title: "Rework, reprice or replace Naan",
      why: "You sell only 4 a week, and keep Rs 20 on each one.",
      how: "Estimated as if those sales went to a typical dish instead, where you keep Rs 370.",
    });
  });

  it("says which figures leave VAT out, and never names a price no guest sees", () => {
    const vat = { type: "reprice_plowhorse" as const, evidence: { weekly_units: 48.75, price: 17.14, unit_cost: 4, median_unit_margin: 20.22 } };
    expect(words(vat, "AED", true)).toEqual({
      title: "Raise the price of Naan by 5%",
      why: "You sell about 49 a week, but each one has earned you less than your typical dish.",
      how: "Estimated with a price 5% higher and 4% fewer sold. It sells for AED 17.14 (excl. VAT) and its ingredients cost AED 4.00; on a typical dish you keep AED 20.22 (excl. VAT).",
    });
    expect(words({ evidence: { weekly_units: 27.5, unit_margin: 7.89, median_units: 124 } }, "GBP", true).why).toBe(
      "You keep £7.89 (excl. VAT) on each one, but sell only about 28 a week.",
    );
  });

  it("names a size in brackets, and only a size", () => {
    const evidence = { weekly_units: 12.5, unit_margin: 2430, median_units: 94 };
    expect(words({ item: "Mutton Karahi — 1 kg", option_id: "o", evidence }).title).toBe("Put Mutton Karahi (1 kg) where guests see it first");
    expect(words({ item: "Fish — of the day", evidence }).title).toBe("Put Fish — of the day where guests see it first");
  });

  it("says when a dish loses money", () => {
    expect(words({ type: "review_dog", evidence: { weekly_units: 0.5, unit_margin: -20, median_unit_margin: 370 } }).why).toBe(
      "You sell only about 0.5 a week, and lose Rs 20 on each one.",
    );
  });

  it("says lose, never a minus sign, wherever a dish or the typical dish loses money", () => {
    expect(words({ evidence: { weekly_units: 4, unit_margin: -20, median_units: 94 } }).why).toMatch(/^You lose Rs 20 on each one/);
    expect(words({ type: "reprice_plowhorse", evidence: { weekly_units: 4, price: 60, unit_cost: 9, median_unit_margin: -5 } }).how).toMatch(/on a typical dish you lose Rs 5\.$/);
    expect(words({ type: "review_dog", evidence: { weekly_units: 4, unit_margin: -20, median_unit_margin: -5 } }).how).toMatch(/where you lose Rs 5\.$/);
  });

  it("names the new price only when it still reads as a 5% rise after rounding", () => {
    const title = (price: number) => words({ type: "reprice_plowhorse", evidence: { weekly_units: 4, price, unit_cost: 1, median_unit_margin: 370 } }).title;
    expect(title(1250)).toBe("Raise Naan from Rs 1,250 to Rs 1,313");
    for (const price of [5, 10, 50]) expect(title(price)).toBe("Raise the price of Naan by 5%");
  });

  it("turns prep targets into amounts to have ready", () => {
    const prep = {
      type: "prep_target" as const, item_id: null, item: "Naan, Roti", title: "Prep targets for 2026-12-24",
      evidence: { "Naan forecast / prep": "15.2 / 26", "Roti forecast / prep": "9.4 / 18" }, estimated_impact_per_week: null,
    };
    expect(words(prep)).toEqual({
      title: "Get ready for Thursday 24 December",
      why: "Have enough for an estimated 26 Naan, 18 Roti.",
      how: "Estimated sales: 15.2 Naan, 9.4 Roti. The amounts to have ready are the top of the likely range, rounded up.",
    });
  });

  it("shows a gain, a loss and nothing", () => {
    expect(plain(impactText(6075, "PKR"))).toBe("+Rs 6,075");
    expect(plain(impactText(-209.46, "AED"))).toBe("-AED 209.46");
    expect(plain(impactText(0, "GBP"))).toBe("£0.00");
    expect(plain(impactText(-0.2, "PKR"))).toBe("Rs 0");
  });

  it("names menu groups without jargon", () => {
    expect(CLASS_WORDS).toEqual({
      star: "Sells well, earns well", plowhorse: "Sells well, earns little",
      puzzle: "Earns well, sells little", dog: "Sells little, earns little",
    });
  });

  it("lists the best sellers, with the sizes of a dish together", () => {
    const row = (item_id: string, name: string, units: number, contribution: number, option_id: string | null = null) =>
      ({ item_id, option_id, name, units, weekly_units: units / 4, contribution }) as MenuEngineeringItem;
    const rows = [row("r", "Raita", 199, 199 * 120), row("k", "Karahi — 1 kg", 131, 131 * 1150, "a"), row("n", "Naan", 474, 474 * 51), row("k", "Karahi — ½ kg", 123, 123 * 600, "b")];
    expect(bestSellers(rows, 2)).toEqual([
      { id: "n", name: "Naan", weekly: 118.5, margin: 51 },
      { id: "k", name: "Karahi", weekly: 63.5, margin: (131 * 1150 + 123 * 600) / 254 },
    ]);
  });
});

describe("testedText", () => {
  const forecast = (over: Partial<DailyBrief["forecast"]>): DailyBrief["forecast"] => ({
    method: "hgb", model_name: null, history_days: 91, low_confidence: false, points: [],
    backtest: [{ method: "hgb", wape: 0.1234, mae: 1, n_points: 9 }, { method: "seasonal_naive", wape: 0.2, mae: 1, n_points: 9 }], ...over,
  });
  it("says how far off the forecast was, and how far off repeating last week would be", () => {
    expect(testedText(forecast({}))).toBe("Tested on past weeks: off by about 12%. Repeating the week before was off by about 20%.");
    expect(testedText(forecast({ method: "seasonal_naive" }))).toBe("Tested on past weeks: off by about 20%.");
  });
  it("never claims a test that was not done", () => {
    expect(testedText(forecast({ low_confidence: true, backtest: [], history_days: 12 }))).toBe("Too little history to test (12 days).");
    expect(testedText(forecast({ backtest: [{ method: "hgb", wape: null, mae: 0, n_points: 9 }] }))).toBe("Could not be tested: nothing sold in the test weeks.");
  });
});

describe("placeNames", () => {
  const at = (name: string, x: number, y: number) => ({ item: { ...item(name, 1, 1), name }, x, y });
  it("names dots on the side with room and leaves out names that would overlap", () => {
    const names = placeNames([at("Naan", 200, 50), at("Roti", 203, 52), at("Karahi", 40, 20)], 0, 220);
    expect(names.map((n) => [n.text, n.anchor])).toEqual([["Naan", "end"], ["Karahi", "start"]]);
    expect(placeNames([at("Mango Lassi (Large)", 100, 20)], 36, 150)).toEqual([]); // room on neither side
  });
});
