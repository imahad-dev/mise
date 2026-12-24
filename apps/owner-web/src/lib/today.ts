// apps/owner-web/src/lib/today.ts
// Types and pure rules for the Today page. Mirrors services/api/src/schemas/today.py; decimals arrive as strings.
import type { FloorTile } from "./floor";

export interface PaidBill {
  id: string;
  label: string | null;
  amount: string;
  settled_at: string;
}

export interface UsualDay {
  days: number;
  by_now: string;
  full_day: string;
  hourly: string[];
}

export interface TodaySales {
  day: string;
  weekday: string;
  server_time: string;
  timezone: string;
  paid_total: string;
  bills: PaidBill[];
  hourly: string[];
  usual: UsualDay | null;
  includes_simulated: boolean;
  prices_include_tax: boolean;
}

export type TileAction = "open" | "approve" | "done" | "settle" | "clear";

export function tileWords(t: FloorTile): string {
  switch (t.state) {
    case "free":
      return "Free";
    case "seated":
      return t.waiting_for_open ? "Guests waiting to order" : "No order yet";
    case "ordered":
      return "In the kitchen";
    case "served":
      return "Eating";
    case "approval_needed":
      return "First order to approve";
    case "called":
      return t.reason_label ?? "Waiter called";
    case "paying":
      return "Wants to pay";
    case "needs_clearing":
      return "Needs clearing";
  }
}

export function tileAction(t: FloorTile): TileAction | null {
  if (!t.sitting_open && (t.state === "free" || t.waiting_for_open)) return "open";
  if (t.state === "approval_needed") return "approve";
  if (t.state === "called" && t.call_id) return "done";
  if (t.state === "paying" && t.bill_id) return "settle";
  if (t.state === "needs_clearing") return "clear";
  return null;
}

/** Colour comes only from the server's level, so Today, Floor and the menu count always agree. */
export function tileColour(t: FloorTile): string {
  if (t.level === "red") return "bg-now text-cream";
  if (t.level === "amber") return "bg-soon text-soon-ink";
  return t.state === "free" ? "bg-paper-2 text-ink-muted" : "bg-busy text-terracotta";
}

/** F1, T2, T10: a table's place on the wall never moves. */
export const wallOrder = (tiles: FloorTile[]) =>
  [...tiles].sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));

/** Exactly the tables in the menu's Floor count. */
export const needYou = (tiles: FloorTile[]) =>
  wallOrder(tiles)
    .filter((t) => t.level !== "none")
    .sort((a, b) =>
      a.level !== b.level ? (a.level === "red" ? -1 : 1) : (a.since ?? "9").localeCompare(b.since ?? "9"),
    );

/** "2026-12-24" -> "Thursday 24 December", or the parts asked for. */
export const dayText = (day: string, parts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { ...parts, timeZone: "UTC" }).replace(",", "");

export const clock = (ms: number, timeZone?: string) => new Date(ms).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone });

export const hourText = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;

export const minutesText = (ms: number) => `${Math.floor(ms / 60_000)} min`;

/** Bill amounts before what goes on top: the tax too, where menu prices leave it out. */
export const paidWords = (sales: Pick<TodaySales, "prices_include_tax">) =>
  sales.prices_include_tax ? "incl. VAT, before any service charge" : "before any tax or service charge";

export function compareText(
  paid: number,
  usual: UsualDay | null,
  weekday: string,
  money: (n: number) => string,
): { text: string; ahead: boolean } {
  if (!usual) return { text: `Not enough past ${weekday}s to compare yet`, ahead: false };
  const byNow = Number(usual.by_now);
  const gap = paid - byNow;
  if (Math.abs(gap) <= byNow * 0.02) return { text: `About the same as a usual ${weekday}`, ahead: false };
  return gap > 0
    ? { text: `${money(gap)} ahead of a usual ${weekday}`, ahead: true }
    : { text: `${money(-gap)} behind a usual ${weekday}`, ahead: false };
}

/** The money the whole bar stands for: the usual close or tonight so far, whichever is larger, plus a tenth. */
export const barScale = (paid: number, onTables: number, usualClose: number | null) =>
  Math.max(usualClose ?? 0, paid + onTables) * 1.1 || 1;

/** Bills paid since the last look; none on the first load. */
export const newlyPaid = (before: Set<string> | null, bills: { id: string }[]) =>
  before ? bills.filter((b) => !before.has(b.id)).map((b) => b.id) : [];
