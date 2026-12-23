export interface NavLink {
  href: string;
  label: string;
}

const SERVICE: NavLink[] = [
  { href: "/", label: "Today" },
  { href: "/floor", label: "Floor" },
  { href: "/bills", label: "Bills" },
  { href: "/kitchen", label: "Kitchen" },
];
// The API gives this data to owners only (owner_access); staff would just see a refusal.
const OWNER_ONLY: NavLink[][] = [
  [
    { href: "/sales", label: "Sales" },
    { href: "/reviews", label: "Reviews" },
    { href: "/ai", label: "What-if" },
  ],
  [
    { href: "/menu", label: "Menu" },
    { href: "/tables", label: "Tables & QR" },
  ],
];

export const navFor = (role: "owner" | "staff"): NavLink[][] => (role === "staff" ? [SERVICE] : [SERVICE, ...OWNER_ONLY]);
