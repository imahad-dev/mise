import { describe, expect, it } from "vitest";
import { activeLabel, allergenWords, keepUnits, ordersAtTable, ticketAge } from "./kitchen";

const N = "\u00a0";

describe("activeLabel", () => {
  it("is singular only for exactly one", () => {
    expect(activeLabel(0)).toBe("0 orders");
    expect(activeLabel(1)).toBe("1 order");
    expect(activeLabel(2)).toBe("2 orders");
    expect(activeLabel(100)).toBe("100 orders");
  });
});

describe("ordersAtTable", () => {
  const t4 = { table_id: "t4" };
  it("counts the tickets of the same table only", () => {
    expect(ordersAtTable(t4, [t4, { table_id: "t4" }, { table_id: "t5" }])).toBe(2);
    expect(ordersAtTable(t4, [t4, { table_id: "t5" }])).toBe(1);
  });
  it("never groups pickups, which share the counter, or orders with no table", () => {
    const pickup = { table_id: "counter", pickup_label: "K-001" };
    expect(ordersAtTable(pickup, [pickup, { table_id: "counter", pickup_label: "K-002" }])).toBe(1);
    expect(ordersAtTable({ table_id: null }, [{ table_id: null }, { table_id: null }])).toBe(1);
  });
});

describe("ticketAge", () => {
  it("ages a ticket at 10 and 20 minutes", () => {
    expect(ticketAge(9)).toBe("bg-busy text-terracotta");
    expect(ticketAge(10)).toBe("bg-soon text-soon-ink");
    expect(ticketAge(19)).toBe("bg-soon text-soon-ink");
    expect(ticketAge(20)).toBe("bg-now text-cream");
  });
});

describe("allergenWords", () => {
  it("names every allergy, in words", () => {
    expect(allergenWords(["milk", "tree_nuts", "sesame"])).toBe("milk, tree nuts, sesame");
  });
});

describe("keepUnits", () => {
  it("joins a number and its unit with a non-breaking space", () => {
    expect(keepUnits("Mutton karahi 1 kg")).toBe(`Mutton karahi 1${N}kg`);
    expect(keepUnits("Half 0.5 kg, 250 g, 330 ml")).toBe(`Half 0.5${N}kg, 250${N}g, 330${N}ml`);
    expect(keepUnits("1 KG")).toBe(`1${N}KG`);
    expect(keepUnits("1 kg + 2 kg")).toBe(`1${N}kg + 2${N}kg`);
  });

  it("leaves everything else alone", () => {
    expect(keepUnits("")).toBe("");
    expect(keepUnits("1kg")).toBe("1kg");
    for (const s of ["2 garlic naan", "10 lemons", "2 grams of saffron", "3 pcsx"]) {
      expect(keepUnits(s)).toBe(s);
    }
  });

  it("really inserts a non-ASCII space", () => {
    expect(keepUnits("1 kg")).not.toBe("1 kg");
  });

  it("is idempotent", () => {
    expect(keepUnits(keepUnits("1 kg"))).toBe(keepUnits("1 kg"));
  });
});
