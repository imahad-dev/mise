import type { OwnerChoiceGroup } from "../components/ChoiceEditor";
import type { OwnerSize } from "../components/ServesEditor";

/** Rules for the Menu page's rows. */

interface MenuTranslation {
  language: string;
  name: string;
  description?: string | null;
}

export interface OwnerMenuItem {
  id: string;
  restaurant_id: string;
  category: string;
  price: string | number;
  unit_cost: string | number;
  ingredients: string[];
  allergens: string[];
  allergen_verified: boolean;
  dietary_verified: boolean;
  is_vegetarian: boolean;
  is_vegan: boolean;
  is_gluten_free: boolean;
  available: boolean;
  /** Read from a photo: guests don't see it until the owner checks it. */
  held: boolean;
  is_pay_forward: boolean;
  choice_groups: OwnerChoiceGroup[];
  serves_min: number | null;
  serves_max: number | null;
  spice_level: number | null;
  sizes: OwnerSize[];
  translations: MenuTranslation[];
}

/** The English name first, with the local one beside it, whatever order the API sends. */
export function dishNames(i: OwnerMenuItem): { main: string; local: MenuTranslation | null } {
  const en = i.translations.find((t) => t.language === "en");
  const other = i.translations.find((t) => t.language !== "en") ?? null;
  return en ? { main: en.name, local: other } : { main: other?.name ?? "Unnamed dish", local: null };
}

/** A dish with sizes is priced and costed from its cheapest size. */
export function dishPrice(i: OwnerMenuItem): { from: boolean; price: number; cost: number; keep: number } {
  const cheapest = [...i.sizes].sort((a, b) => Number(a.price) - Number(b.price))[0];
  const { price, unit_cost } = cheapest ?? i;
  return { from: i.sizes.length > 0, price: Number(price), cost: Number(unit_cost), keep: Number(price) - Number(unit_cost) };
}

/** What nobody has confirmed yet; null when allergens and diet are both checked. */
export function missingCheck(i: OwnerMenuItem): string | null {
  if (!i.allergen_verified) return "Not checked";
  return i.dietary_verified ? null : "Diet not checked";
}

export interface MenuFilter {
  text: string;
  section: string;
  status: "" | "on_menu" | "sold_out" | "held" | "unchecked";
}

export const NO_FILTER: MenuFilter = { text: "", section: "", status: "" };

export function matches(i: OwnerMenuItem, f: MenuFilter): boolean {
  const text = f.text.trim().toLowerCase();
  if (text && !i.translations.some((t) => t.name.toLowerCase().includes(text))) return false;
  if (f.section && i.category !== f.section) return false;
  if (f.status === "on_menu") return i.available && !i.held;
  if (f.status === "sold_out") return !i.available;
  if (f.status === "held") return i.held;
  if (f.status === "unchecked") return missingCheck(i) !== null;
  return true;
}
