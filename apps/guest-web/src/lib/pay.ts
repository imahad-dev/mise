import { formatPrice, type LineChoice } from "ui";
import type { TranslationDict } from "../i18n";

/** Mirrors GuestBillDetail in services/api/src/schemas/payments.py. Decimals arrive as strings. */
export type Method = "cash" | "card" | "wallet" | "raast" | "bank_transfer";

export interface MethodPreview {
  method: Method;
  label: string;
  payment_class: "standard" | "digital";
  tax_rate: string;
  tax_amount: string;
  total: string;
  /** VAT is already in the prices (UK, Dubai): one total for every method. */
  tax_included: boolean;
}

export interface PaymentClaim {
  method: Method;
  reference: string | null;
  /** Includes the optional service when the guest chose it. */
  total: string;
  claimed_at: string;
  service_included: boolean;
}

export interface PaymentDetails {
  raast_id: string | null;
  jazzcash: string | null;
  easypaisa: string | null;
  iban: string | null;
  account_title: string | null;
  sample: boolean;
}

/** Mirrors GuestReview in services/api/src/schemas/reviews.py. */
export interface GuestReview {
  sent: boolean;
  dishes: { menu_item_id: string; name: string }[];
  google_url: string | null;
}

export interface GuestBill {
  bill_no: number | null;
  status: "open" | "settled" | "cancelled" | string;
  bill_requested_at: string | null;
  lines: { name: string; option_label: string | null; choices?: LineChoice[]; quantity: number; unit_price: string; line_total: string }[];
  subtotal: string;
  currency: string;
  methods: MethodPreview[];
  payment_details: PaymentDetails;
  claim: PaymentClaim | null;
  voided: { name: string; option_label: string | null; choices?: LineChoice[]; quantity: number }[];
  order_status: string | null;
  /** Set only on a settled bill. */
  payment_method: Method | null;
  tax_rate: string | null;
  /** Settled bills: true when VAT was inside the prices (UK, Dubai). */
  tax_included?: boolean;
  total: string | null;
  /** The optional service charge; "0.0000" / "0.00" where none applies. */
  service_charge_rate: string;
  service_charge_amount: string;
  /** Counter pickup bills only: "K-042". */
  pickup_label?: string | null;
  /** Pay-it-forward chai on this bill once settled. */
  pay_forward_count?: number;
  /** Set once this order can be reviewed, or has been. */
  review?: GuestReview | null;
}

/** The API's 409 detail for a stale guest session (services/api/src/services/bills.py). */
export const VISIT_ENDED = "Your visit has ended — scan the table QR again";

export const needsReference = (method: string) => method === "wallet" || method === "raast" || method === "bank_transfer";

/** Same rule as REFERENCE in services/api/src/schemas/bills.py: ASCII only, 1-64 characters. */
export const isValidReference = (reference: string) => /^[A-Za-z0-9 _\-./#]{1,64}$/.test(reference.trim());

export type BillState = "none" | "open" | "claimed" | "paid" | "cancelled" | "ended";

/** What the order page says; the guest's own settled bill stays readable after the visit ends. */
export function billState(bill: GuestBill | null, ended: boolean): BillState {
  if (bill?.status === "settled") return "paid";
  if (bill?.status === "cancelled") return "cancelled";
  if (ended) return "ended";
  if (!bill) return "none";
  return bill.claim ? "claimed" : "open";
}

/** The sentence a guest sees after choosing a method; at the counter cash and card are paid there. */
export function claimParts(claim: PaymentClaim, dict: TranslationDict, lang: string, currency: string, counter = false): SentenceParts {
  const total = formatPrice(Number(claim.total), currency, lang);
  if (claim.method === "cash") return { template: counter ? dict.counter.cash : dict.pay.cash, values: { total } };
  if (claim.method === "card") return { template: counter ? dict.counter.card : dict.pay.card, values: { total } };
  return { template: dict.pay.sent, values: { total } };
}

/** A sentence with `{total}` still unfilled, so the page can render the amount in the money face (`figureParts`). */
export interface SentenceParts { template: string; values: Record<string, string> }

const fill = (p: SentenceParts) => p.template.replace("{total}", () => p.values.total);

export const claimMessage = (...a: Parameters<typeof claimParts>): string => fill(claimParts(...a));

export type CounterState = "awaiting" | "preparing" | "ready" | "collected" | "cancelled";

/** Where a counter pickup order stands for the guest; null for table bills. A revived bill reads as open again. */
export function counterState(bill: GuestBill | null): CounterState | null {
  if (!bill?.pickup_label) return null;
  if (bill.status === "cancelled") return "cancelled";
  if (bill.status !== "settled") return "awaiting";
  if (bill.order_status === "collected") return "collected";
  return bill.order_status === "bumped" ? "ready" : "preparing";
}

/** The venue details a guest needs for this method, in display order; empty values are left out. */
export function detailsFor(method: Method, d: PaymentDetails): { key: keyof TranslationDict["pay"]["labels"]; value: string }[] {
  const keys = ({
    wallet: ["jazzcash", "easypaisa", "account_title"],
    raast: ["raast_id", "account_title"],
    bank_transfer: ["iban", "account_title"],
  } as const)[method as "wallet" | "raast" | "bank_transfer"] ?? [];
  return keys.flatMap((key) => (d[key] ? [{ key, value: d[key] as string }] : []));
}

/** The reference field after switching to a method: the claim's own reference for its method, else empty. */
export const referenceFor = (method: Method, claim: PaymentClaim | null) =>
  claim && claim.method === method ? (claim.reference ?? "") : "";

/** Copy to the clipboard; false (never a throw) when the browser has no clipboard or refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** "Paid Rs 2,714 (incl. 16% sales tax) by Cash" for a settled bill, else null. */
export function paidParts(bill: GuestBill, dict: TranslationDict, lang: string): SentenceParts | null {
  if (bill.status !== "settled" || bill.total === null || bill.tax_rate === null || !bill.payment_method) return null;
  const method = dict.pay.methods[bill.payment_method] ?? bill.payment_method;
  return {
    template: (bill.tax_included ? dict.pay.paidVatIncluded : dict.pay.paidAmount)
      .replace("{rate}", () => percent(bill.tax_rate!, lang))
      .replace("{method}", () => method),
    values: { total: formatPrice(Number(bill.total), bill.currency, lang) },
  };
}

export function paidText(bill: GuestBill, dict: TranslationDict, lang: string): string | null {
  const p = paidParts(bill, dict, lang);
  return p && fill(p);
}

/** The thank-you for pay-it-forward chai on a settled bill, else null. */
export function payForwardThanks(bill: GuestBill, dict: TranslationDict): string | null {
  const n = bill.pay_forward_count ?? 0;
  return bill.status === "settled" && n > 0 ? dict.bill.payForward.replace("{count}", String(n)) : null;
}

/** A rate as a fraction ("0.125") to a percentage in the guest's language, always in Latin digits: "12.5". */
export const percent = (rate: string, lang: string) =>
  new Intl.NumberFormat(lang, { maximumFractionDigits: 2, numberingSystem: "latn" }).format(Number(rate) * 100);

/** What the guest pays for a method: the method total plus the optional service when chosen. */
export const payTotal = (m: MethodPreview, serviceAmount: string, withService: boolean) =>
  Number(m.total) + (withService ? Number(serviceAmount) : 0);

/** Mirrors CartTotalResponse in services/api/src/schemas/payments.py. */
export interface CartCost {
  methods: MethodPreview[];
  service_charge_rate: string;
  service_charge_amount: string;
}

/** The different totals a cart can come to: cash and card carry different tax in Pakistan, one total elsewhere. */
export const cartTotals = (cost: CartCost) =>
  cost.methods.filter((m, i, all) => all.findIndex((o) => o.total === m.total) === i);

/** "Add optional service (12.5%)" from the template and the rate as a fraction. */
export const serviceLine = (rate: string, template: string, lang: string) => template.replace("{rate}", percent(rate, lang));

/** The menu's tax line: VAT already in the price (UK, Dubai) or sales tax added to the bill. */
export const menuTaxNote = (pricesIncludeTax: boolean, dict: TranslationDict) =>
  pricesIncludeTax ? dict.menu.pricesIncludeVat : dict.menu.taxNote;
