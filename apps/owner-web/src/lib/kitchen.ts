/** Header count on the kitchen screen: "1 order", "3 orders". */
export const activeLabel = (n: number) => `${n} ${n === 1 ? "order" : "orders"}`;

interface TableTicket {
  table_id?: string | null;
  pickup_label?: string | null;
}

/**
 * How many of these tickets are for this one's table, counting itself: each phone at a table sends
 * its own ticket. A pickup order goes to one guest, so it always counts as one.
 */
export const ordersAtTable = (order: TableTicket, waiting: TableTicket[]) =>
  order.table_id && !order.pickup_label ? waiting.filter((o) => o.table_id === order.table_id && !o.pickup_label).length : 1;

/** The ticket's top band: amber from 10 minutes, red from 20. The minutes are always written on it too. */
export const ticketAge = (minutes: number) =>
  minutes >= 20 ? "bg-now text-cream" : minutes >= 10 ? "bg-soon text-soon-ink" : "bg-busy text-terracotta";

/** ["milk", "tree_nuts"] as "milk, tree nuts". */
export const allergenWords = (allergens: string[]) => allergens.join(", ").replaceAll("_", " ");

/**
 * The guest's allergens nobody has checked this dish for. Not from allergen_status: its "contains"
 * would hide that the guest's other allergies are unchecked.
 */
export const uncheckedAllergens = (item: { allergen_verified: boolean; matched_allergens: string[] }, avoid: string[]) =>
  item.allergen_verified ? [] : avoid.filter((a) => !item.matched_allergens.includes(a));

/** Keeps "1 kg" on one line: a non-breaking space (U+00A0) between a number and its unit. */
export function keepUnits(text: string): string {
  return text.replace(/(\d) (kg|g|ml|l|pc|pcs)\b/gi, "$1\u00a0$2");
}
