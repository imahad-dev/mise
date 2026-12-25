# Owner App Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the whole owner app the approved plum tile design and open it on a new Today page where every paid bill is a brick in tonight's sales.

**Architecture:** The owner app overrides the shared colour and font tokens in its own `globals.css`, so guest pages cannot change. One new read-only endpoint computes today's payments against a usual same weekday. Today is assembled from parts shared with Floor (`TableTile`, `useFloorActions`) and Bills (`BillSheet`), plus one new `BrickBar`.

**Tech Stack:** FastAPI, async SQLAlchemy 2, Next.js 15, React 19, Tailwind v4, Vitest, Playwright, `@fontsource-variable/archivo`.

**Spec:** `docs/superpowers/specs/2026-12-24-owner-redesign-design.md`. Read it first; it wins over this plan if they disagree.

---

## Rules for every task

- Branch `feat/owner-redesign`. Small commits. No `Co-Authored-By` line and no "Generated with" footer.
- Never read `.env`. Never run `docker compose config`, `printenv` or `env`. Always `LLM_PROVIDER=mock DEMO_MODE=true` for the stack.
- Leave `.claude/`, `.impeccable/` and `.taste-skill/` uncommitted.
- A changed test needs its reason in the commit message. Never skip, loosen or delete a check to make it pass.
- `make` is not installed here. Commands (from the repo root, Git Bash):

```bash
# API tests (one file, or leave the file off for all)
docker compose build api-test && docker compose run --rm api-test pytest tests/test_today.py -q
# Python lint
uv run --project services/api ruff check services/ scripts/ && uv run --project services/api ruff format --check services/ scripts/
# Owner app and shared package
pnpm --filter owner-web test && pnpm --filter owner-web lint && pnpm --filter owner-web exec tsc --noEmit
pnpm --filter ui test && pnpm --filter ui lint
# Rebuild and restart the running stack
LLM_PROVIDER=mock DEMO_MODE=true docker compose up -d --build --wait
```

- House style for all owner pages: page title through `PageHeader`; money and table names use the `narrow` class; no `font-mono`, `font-serif`, `uppercase`, `tracking-wider`, emoji, shadows or `rounded-2xl`; red (`now`) and amber (`soon`) only where a table or ticket needs someone.

## File map

| File | Job |
|---|---|
| `apps/owner-web/src/app/globals.css` | owner tokens, font, `narrow`, `btn-tile`, printed-bill pin |
| `apps/owner-web/src/components/Logo.tsx`, `public/brand/logo-mark.svg` | the mark |
| `packages/ui/src/app-shell.tsx` | plum side menu, phone tabs, More sheet |
| `services/api/src/services/today.py`, `schemas/today.py`, `routers/today.py` | today's figures |
| `apps/owner-web/src/lib/today.ts` | pure rules for tiles, bricks and comparison words |
| `apps/owner-web/src/hooks/use-floor-actions.ts` | open, approve, done, clear: shared by Today and Floor |
| `apps/owner-web/src/components/TableTile.tsx` | one table |
| `apps/owner-web/src/components/FloorNotices.tsx` | action errors, refused clear, table codes |
| `apps/owner-web/src/components/BillSheet.tsx` | view, settle and void a bill |
| `apps/owner-web/src/components/BrickBar.tsx` | the sales bar and its move |
| `apps/owner-web/src/app/(dashboard)/page.tsx` | Today |
| `apps/owner-web/src/app/(dashboard)/sales/` | Sales (moved from `brief/`) |
| `apps/owner-web/src/components/RunChart.tsx` | today against usual, as two lines |
| `apps/owner-web/src/lib/menu.ts` | dish name, price and filter rules |

---

## Stage 1: Look, menu and sign-in

### Task 1: Owner colours and type

**Files:**
- Modify: `apps/owner-web/package.json` (dependency), `apps/owner-web/src/app/globals.css`, `apps/owner-web/src/app/bills/[id]/print/page.tsx:57`
- Create: `apps/owner-web/src/app/tokens.test.ts`

- [ ] **Step 1: Write the failing contrast test**

It reads the real CSS, so the test cannot drift from what ships.

```ts
// apps/owner-web/src/app/tokens.test.ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrast } from "ui";

const css = readFileSync(fileURLToPath(new URL("./globals.css", import.meta.url)), "utf8");
const token = (name: string) => {
  const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`no --color-${name} in globals.css`);
  return m[1];
};

describe("owner colours", () => {
  it.each([
    ["ink", "paper"], ["ink-muted", "paper"], ["ink-muted", "paper-2"],
    ["cream", "terracotta"], ["cream", "terracotta-strong"], ["rail", "terracotta"],
    ["terracotta", "busy"], ["cream", "now"], ["soon-ink", "soon"], ["good", "paper"],
    ["danger-fg", "paper"], ["danger-fg", "danger-bg"], ["warn-fg", "warn-bg"], ["safe-fg", "safe-bg"],
    ["cream", "espresso"], ["kds-muted", "espresso"],
  ])("%s on %s is readable (4.5)", (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it("field borders can be seen (3.0)", () => {
    expect(contrast(token("field"), token("paper"))).toBeGreaterThanOrEqual(3);
  });
});
```

- [ ] **Step 2: Run it.** `pnpm --filter owner-web exec vitest run src/app/tokens.test.ts`. Expected: FAIL, `no --color-ink in globals.css`.

- [ ] **Step 3: Add the font**

```bash
pnpm --filter owner-web add @fontsource-variable/archivo@^5
```

Check that `apps/owner-web/node_modules/@fontsource-variable/archivo/wdth.css` exists and declares `font-family: 'Archivo Variable'` with a `font-stretch` range.

- [ ] **Step 4: Replace `globals.css`**

```css
@import "tailwindcss";
@import "ui/theme.css";
@import "@fontsource-variable/archivo/wdth.css";

/* The owner app's own look. Same token names as the shared theme, so shared classes keep working
   and guest pages, which do not load this file, cannot change. `terracotta` carries plum here. */
@theme {
  --color-paper: #ffffff;
  --color-paper-2: #f5eff3;
  --color-card: #ffffff;
  --color-ink: #2a1426;
  --color-ink-muted: #6a5163;
  --color-line: #e6dbe3;
  --color-field: #8d7186;
  --color-terracotta: #381932;
  --color-terracotta-strong: #5b2f53;
  --color-cream: #ffffff;
  --color-olive: #1f6b3b;
  --color-rail: #eedfe9; /* links on the plum side menu */
  --color-rail-2: #4a2543; /* venue switcher and hover on plum */

  --color-busy: #e0cbda;
  --color-now: #cf2f1b;
  --color-soon: #ffb52e;
  --color-soon-ink: #2f1c00;
  --color-good: #1f6b3b;

  --color-danger-bg: #fbe3df;
  --color-danger-fg: #9c1f10;
  --color-warn-bg: #ffebc2;
  --color-warn-fg: #6b4300;
  --color-safe-bg: #ddeee2;
  --color-safe-fg: #1f6b3b;

  --color-espresso: #220d1e;
  --color-kds-card: #3a1c34;
  --color-kds-muted: #d3bccb;

  --font-sans: "Archivo Variable", Archivo, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-serif: "Archivo Variable", Archivo, system-ui, sans-serif;
}

/* Table names and money: Archivo's narrow width, digits that keep their place. */
@utility narrow {
  font-stretch: 78%;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

@layer base {
  body {
    font-size: 0.9375rem;
  }
  h1,
  h2,
  h3 {
    font-weight: 650;
  }
  :focus-visible {
    outline: 3px solid var(--color-soon);
    outline-offset: 2px;
    box-shadow: 0 0 0 2px var(--color-terracotta); /* keeps the ring visible on white */
  }
}

@layer components {
  .btn-primary,
  .btn-ghost,
  .btn-dark,
  .btn-danger {
    border-radius: 5px;
  }
  .btn-ghost {
    border-color: var(--color-field);
  }
  .btn-danger {
    background: var(--color-danger-fg);
  }
  /* The one action on a coloured table tile. */
  .btn-tile {
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border-radius: 5px;
    background: #fff;
    color: var(--color-ink);
    font-weight: 650;
  }
  .btn-tile:disabled {
    opacity: 0.6;
  }
  .btn-quiet {
    min-height: 44px;
    font-weight: 600;
    color: var(--color-terracotta);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .mise-card {
    border-radius: 8px;
  }
  .stat-tile {
    border: 0;
    border-radius: 8px;
    background: var(--color-paper-2);
  }
  .chip {
    border-radius: 4px;
  }
  .chip-neutral {
    color: var(--color-ink-muted);
  }
  .sheet {
    border-radius: 8px 8px 0 0;
  }
  @media (min-width: 640px) {
    .sheet {
      border-radius: 8px;
    }
  }
  .field {
    width: 100%;
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-field);
    border-radius: 5px;
    background: #fff;
    color: var(--color-ink);
  }

  /* The printed bill belongs to the venue, not to this redesign: it keeps its old ink and ground. */
  .sample-bill {
    --color-ink: #2b2118;
    --color-ink-muted: #6b5a48;
  }
  body:has(.sample-bill) {
    background: #f6f0e6;
  }
}
```

- [ ] **Step 5: Pin the printed bill.** In `bills/[id]/print/page.tsx:57` add `sample-bill` to the start of the `<main>` class list.

- [ ] **Step 6: Restyle the shared stat tile.** In `packages/ui/src/components.tsx`, `StatTile` is used only by the owner app (check: `grep -rn "StatTile" apps/guest-web/src` prints nothing). Change its label class to `block text-sm font-medium text-ink-muted` and its value class to `narrow text-3xl text-ink`. In `PageHeader`, change `text-3xl` to `text-[26px] leading-tight`. Run `pnpm --filter ui test`.

- [ ] **Step 7: Run** the Step 2 command (PASS, 17 checks), then `pnpm --filter owner-web test` and `lint`.

- [ ] **Step 8: Commit**

```bash
git add apps/owner-web packages/ui pnpm-lock.yaml
git commit -m "feat(owner): plum colours and Archivo for the owner app"
```

### Task 2: The Mise mark

**Files:**
- Create: `apps/owner-web/src/components/Logo.tsx`
- Replace: `apps/owner-web/public/brand/logo-mark.svg`, `apps/guest-web/public/brand/logo-mark.svg`

- [ ] **Step 1: Write the icon file.** Same content in both apps:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="80" fill="#381932"/>
  <g transform="translate(64 104)" fill="#fff">
    <rect width="64" height="304"/>
    <rect x="80" y="40" width="64" height="90"/>
    <rect x="160" y="120" width="64" height="90" fill="#ffb52e"/>
    <rect x="240" y="40" width="64" height="90"/>
    <rect x="320" width="64" height="304"/>
  </g>
</svg>
```

- [ ] **Step 2: Write the inline mark** for plum grounds:

```tsx
// apps/owner-web/src/components/Logo.tsx
import React from "react";

/** An M laid from table tiles, one of them lit. Takes the text colour; decorative beside the word Mise. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 384 304" fill="currentColor" aria-hidden="true" className={className}>
      <rect width="64" height="304" />
      <rect x="80" y="40" width="64" height="90" />
      <rect x="160" y="120" width="64" height="90" className="fill-soon" />
      <rect x="240" y="40" width="64" height="90" />
      <rect x="320" width="64" height="304" />
    </svg>
  );
}
```

- [ ] **Step 3: Look at it.** Rebuild, open `http://localhost:3000` (guest landing) and the browser tab icon at 16 px. The M must read at 16 px.

- [ ] **Step 4: Commit.** `git commit -m "feat(brand): new Mise mark laid from table tiles"`

### Task 3: Side menu, phone tabs and staff menu

**Files:**
- Modify: `packages/ui/src/app-shell.tsx`, `packages/ui/src/app-shell.test.tsx`, `packages/ui/src/index.ts`, `apps/owner-web/src/app/(dashboard)/layout.tsx`
- Create: `apps/owner-web/src/lib/nav.ts`, `apps/owner-web/src/lib/nav.test.ts`

- [ ] **Step 1: Write the failing menu test**

```ts
// apps/owner-web/src/lib/nav.test.ts
import { describe, expect, it } from "vitest";
import { navFor } from "./nav";

const hrefs = (role: "owner" | "staff") => navFor(role).flat().map((i) => i.href);

describe("navFor", () => {
  it("gives owners every page once", () => {
    expect(hrefs("owner")).toEqual(["/", "/floor", "/bills", "/kitchen", "/sales", "/reviews", "/ai", "/menu", "/tables"]);
  });
  it("gives staff only the pages the API lets them use", () => {
    expect(hrefs("staff")).toEqual(["/", "/floor", "/bills", "/kitchen"]);
  });
});
```

Run `pnpm --filter owner-web exec vitest run src/lib/nav.test.ts`. Expected: FAIL, cannot resolve `./nav`.

- [ ] **Step 2: Write `nav.ts`**

```ts
// apps/owner-web/src/lib/nav.ts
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
```

Until Task 14, `/sales` does not exist. Add the redirect the other way round for now, in `next.config.ts`:

```ts
  async redirects() {
    return [{ source: "/sales", destination: "/brief", permanent: false }];
  },
```

- [ ] **Step 3: Rewrite the shell test.** The group headings are gone by design (spec, Navigation), so those assertions change. Replace the file's `groups` and tests:

```tsx
const groups: NavItem[][] = [
  [{ href: "/", label: "Today" }, { href: "/floor", label: "Floor" }],
  [{ href: "/sales", label: "Sales" }, { href: "/menu", label: "Menu" }],
];

describe("AppShell", () => {
  const out = renderToStaticMarkup(
    <AppShell brand={<span>Mise</span>} switcher={<span>Venue</span>} groups={groups} tabCount={2} currentPath="/menu/ingest"
      footer={<button>Sign out</button>}
    >
      <p>page</p>
    </AppShell>,
  );

  it("renders every link and the page", () => {
    for (const text of ["Today", "Floor", "Sales", "Menu", "More", "page"]) expect(out).toContain(text);
  });
  it("marks a page current for its own sub-pages, and never marks Today for them", () => {
    expect(out).toMatch(/href="\/menu"[^>]*aria-current="page"/);
    expect(out).not.toMatch(/href="\/"[^>]*aria-current="page"/);
  });
  it("offers sign out in the side menu and in More", () => {
    expect(out.match(/Sign out/g)).toHaveLength(2);
  });
});
```

Import `type NavItem` instead of `NavGroup`. Run `pnpm --filter ui test`: FAIL.

- [ ] **Step 4: Rewrite `app-shell.tsx`**

```tsx
"use client";

import React, { useState } from "react";
import { Sheet } from "./sheet";

export interface NavItem {
  href: string;
  label: React.ReactNode;
}

export interface AppShellProps {
  brand: React.ReactNode;
  /** Venue name or picker. Shown in the side menu, and in More on small screens. */
  switcher?: React.ReactNode;
  /** Links in groups, separated by space. */
  groups: NavItem[][];
  /** How many of the first links become phone tabs; the rest go under More. */
  tabCount: number;
  currentPath: string;
  /** Link component, e.g. next/link. Defaults to a plain anchor. */
  linkAs?: React.ElementType;
  banner?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/** Owner layout: plum side menu from 1024px; below it a top bar and fixed tabs with a More sheet. */
export function AppShell({ brand, switcher, groups, tabCount, currentPath, linkAs: Link = "a", banner, footer, children }: AppShellProps) {
  const [more, setMore] = useState(false);
  const items = groups.flat();
  const rest = items.slice(tabCount);
  const isCurrent = (href: string) => href === currentPath || (href !== "/" && currentPath.startsWith(`${href}/`));
  const current = (href: string) => (isCurrent(href) ? ("page" as const) : undefined);
  const inMore = rest.some((i) => isCurrent(i.href));

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      {banner}
      <header className="flex items-center justify-between gap-3 bg-terracotta px-4 py-3 text-cream lg:hidden">{brand}</header>
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-screen w-[200px] shrink-0 flex-col overflow-y-auto bg-terracotta px-3 py-5 text-rail lg:flex">
          <div className="px-2.5 text-cream">{brand}</div>
          {switcher && <div className="my-4">{switcher}</div>}
          <nav aria-label="Main" className="flex-1 space-y-5">
            {groups.map((group) => (
              <div key={group[0].href}>
                {group.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={current(item.href)}
                    className={`flex min-h-10 items-center justify-between rounded-[5px] px-2.5 font-medium ${
                      isCurrent(item.href) ? "bg-cream text-terracotta" : "hover:bg-rail-2"
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          {footer}
        </aside>
        <main className="min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-8 lg:pb-8">{children}</main>
      </div>
      <nav
        aria-label="Main"
        style={{ gridTemplateColumns: `repeat(${tabCount + 1}, minmax(0, 1fr))` }}
        className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {items.slice(0, tabCount).map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current(item.href)}
            className={`flex min-h-[60px] items-center justify-center gap-1.5 border-t-[3px] text-sm ${
              isCurrent(item.href) ? "border-terracotta font-bold" : "border-transparent font-medium"
            }`}
          >
            {item.label}
          </Link>
        ))}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setMore(true)}
          className={`min-h-[60px] border-t-[3px] text-sm ${inMore ? "border-terracotta font-bold" : "border-transparent font-medium"}`}
        >
          More
        </button>
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} title="More">
        {switcher && <div className="rounded-[5px] bg-terracotta text-cream">{switcher}</div>}
        {rest.length > 0 && (
          <ul>
            {rest.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={current(item.href)}
                  onClick={() => setMore(false)}
                  className="flex min-h-12 items-center border-b border-line font-medium"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="text-ink">{footer}</div>
      </Sheet>
    </div>
  );
}
```

In `packages/ui/src/index.ts` export `type { AppShellProps, NavItem }` (drop `NavGroup`). Run `pnpm --filter ui test && pnpm --filter ui lint`: PASS.

- [ ] **Step 5: Use it in the dashboard layout.** Replace `navGroups` and `DashboardShell`, and the `AppShell` props:

```tsx
/** AppShell with the Floor count; polls once for both the side menu and the phone tabs. */
function DashboardShell(props: Omit<AppShellProps, "groups" | "tabCount">) {
  const count = useFloorCount();
  const { venue } = useVenue();
  const groups = navFor(venue?.role ?? "staff").map((group) =>
    group.map((item) =>
      item.href === "/floor" && count
        ? {
            ...item,
            label: (
              <>
                Floor
                <span className="narrow min-w-[22px] rounded bg-now px-1 text-center text-[13px] text-cream">
                  <span aria-hidden="true">{count}</span>
                  <span className="sr-only">{count === 1 ? "1 table needs someone" : `${count} tables need someone`}</span>
                </span>
              </>
            ),
          }
        : item,
    ),
  );
  return <AppShell groups={groups} tabCount={4} {...props} />;
}
```

`brand` becomes the link with `<Logo className="h-6" />` and `<span className="text-[22px] font-bold">Mise</span>`. `VenueSwitcher` moves to the `switcher` prop; its `<select>` keeps `aria-label="Venue"` and takes `className="min-h-11 w-full rounded-[5px] border-0 bg-rail-2 px-2.5 text-cream"`; the single-venue `<span>` takes `block rounded-[5px] bg-rail-2 px-2.5 py-2.5 text-cream`. `footer` is `<button onClick={handleLogout} className="min-h-11 px-2.5 text-left font-medium">Sign out</button>`. The demo banner text loses nothing. `ServiceReport`-style role checks are not needed: until the venue loads, the smaller staff menu shows, so an owner link never flashes for staff.

- [ ] **Step 6: Run** owner tests and lint, rebuild, and check at 1440, 768 and 390 px that every page is reachable, More opens and closes with Esc, and the tab bar never scrolls sideways.

- [ ] **Step 7: Commit.** `git commit -m "feat(owner): side menu, phone tabs and a staff menu"` and explain in the body that the shell test changed because group headings were removed by design.

### Task 4: Sign-in

**Files:** Modify `apps/owner-web/src/app/login/page.tsx` (JSX only; handlers stay).

- [ ] **Step 1: Replace the returned JSX.** Button names are used by browser tests and stay exactly as they are.

```tsx
  return (
    <div className="grid min-h-screen grid-rows-[180px_1fr] bg-paper text-ink lg:grid-cols-2 lg:grid-rows-1">
      <div className="grid place-items-center bg-terracotta text-cream">
        <Logo className="h-24 lg:h-72" />
      </div>
      <main className="mx-auto w-full max-w-[380px] self-center px-4 py-10 lg:px-0">
        <h1 className="text-[32px] leading-tight">Sign in to Mise</h1>
        {demoMode && <p role="status" className="mt-2 text-warn-fg">Demo environment: synthetic data</p>}
        {error && (
          <p role="alert" className="mt-4 rounded-[5px] bg-danger-bg p-3 text-danger-fg">
            {error}
          </p>
        )}
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block space-y-1 font-semibold">
            <span>Email</span>
            <input
              id="email" type="email" autoComplete="username" required value={email}
              onChange={(e) => setEmail(e.target.value)} disabled={demoLoading !== null} className="field font-normal"
            />
          </label>
          <label className="block space-y-1 font-semibold">
            <span>Password</span>
            <input
              id="password" type="password" autoComplete="current-password" required value={password}
              onChange={(e) => setPassword(e.target.value)} disabled={demoLoading !== null} className="field font-normal"
            />
          </label>
          <button type="submit" disabled={loading || demoLoading !== null || !email.trim() || !password} className="btn-primary w-full">
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>
        {demoMode && (
          <div className="mt-8 space-y-3 border-t border-line pt-6">
            <h2 className="text-[17px]">Try the demo</h2>
            <button type="button" onClick={() => handleDemoLogin("owner")} disabled={demoLoading !== null} className="btn-ghost w-full">
              {demoLoading === "owner" ? "Signing in…" : "Enter as demo owner"}
            </button>
            <button type="button" onClick={() => handleDemoLogin("staff")} disabled={demoLoading !== null} className="btn-ghost w-full">
              {demoLoading === "staff" ? "Opening…" : "Open kitchen display (demo staff)"}
            </button>
          </div>
        )}
      </main>
    </div>
  );
```

Import `Logo` from `../../components/Logo`; drop the unused `Image` import.

- [ ] **Step 2: Check** both demo buttons, a wrong password, and 390 px width. Run tests and lint.
- [ ] **Step 3: Commit.** `git commit -m "feat(owner): sign-in page with the new mark"`

---

## Stage 2: Today

### Task 5: Today's figures (API)

**Files:**
- Create: `services/api/src/schemas/today.py`, `services/api/src/services/today.py`, `services/api/src/routers/today.py`, `services/api/tests/test_today.py`
- Modify: `services/api/src/main.py`

- [ ] **Step 1: Write the failing tests**

```python
"""Today's payments as bricks, against a usual day of the same weekday (owner redesign spec)."""

import itertools
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from tests.helpers import as_member
from tests.test_floor_api import fv  # noqa: F401  (reuses the fixture)

from src.models.bill import Bill
from src.services.today import today_sales

KARACHI = ZoneInfo("Asia/Karachi")
THU = date(2026, 12, 24)
NOW = datetime(2026, 12, 24, 21, 20, tzinfo=KARACHI)
numbers = itertools.count(1)


def at(day: date, hh: int, mm: int = 0, zone: ZoneInfo = KARACHI) -> datetime:
    return datetime(day.year, day.month, day.day, hh, mm, tzinfo=zone)


async def paid(db, v, when: datetime, amount: str, **kw) -> Bill:
    bill = Bill(
        **{
            "restaurant_id": v.r.id,
            "table_id": v.t1.id,
            "bill_no": next(numbers),
            "status": "settled",
            "source": "live",
            "payment_method": "cash",
            "subtotal": Decimal(amount),
            "total": Decimal(amount),
            "settled_at": when,
            **kw,
        }
    )
    db.add(bill)
    await db.flush()
    return bill


def thursdays_ago(n: int) -> date:
    return date.fromordinal(THU.toordinal() - 7 * n)


async def test_todays_bricks_are_settled_bills_in_payment_order(db_session, fv):  # noqa: F811
    late = await paid(db_session, fv, at(THU, 20), "300")
    early = await paid(db_session, fv, at(THU, 13), "200")
    await paid(db_session, fv, at(date(2026, 12, 23), 23, 59), "999")  # yesterday
    db_session.add(
        Bill(restaurant_id=fv.r.id, table_id=fv.t2.id, bill_no=next(numbers), source="live")
    )
    await db_session.flush()

    got = await today_sales(db_session, fv.r, NOW)

    assert [b.id for b in got.bills] == [early.id, late.id]
    assert [b.label for b in got.bills] == ["T1", "T1"]
    assert got.paid_total == Decimal("500.00")
    assert (got.day, got.weekday) == (THU, "Thursday")
    assert len(got.hourly) == 22  # hours 0 to 21, the current one included
    assert [got.hourly[h] for h in (12, 13, 19, 20, 21)] == [0, 200, 200, 500, 500]


async def test_amounts_leave_out_the_service_charge(db_session, fv):  # noqa: F811
    await paid(
        db_session,
        fv,
        at(THU, 20),
        "100",
        total=Decimal("110"),
        service_charge_rate=Decimal("0.1"),
        service_charge_amount=Decimal("10"),
    )
    assert (await today_sales(db_session, fv.r, NOW)).paid_total == Decimal("100.00")


async def test_counter_bills_carry_their_pickup_number(db_session, fv):  # noqa: F811
    fv.r.pickup_prefix = "K"
    await paid(db_session, fv, at(THU, 20), "60", table_id=None, pickup_no=7, pickup_day=THU)
    assert (await today_sales(db_session, fv.r, NOW)).bills[0].label == "K-007"


async def test_cancelled_bills_never_count(db_session, fv):  # noqa: F811
    db_session.add(
        Bill(
            restaurant_id=fv.r.id,
            table_id=fv.t1.id,
            bill_no=next(numbers),
            source="live",
            status="cancelled",
            subtotal=Decimal("50"),
            cancelled_at=at(THU, 20),
        )
    )
    await db_session.flush()
    got = await today_sales(db_session, fv.r, NOW)
    assert got.bills == [] and got.paid_total == 0


async def test_usual_averages_past_days_by_payment_time(db_session, fv):  # noqa: F811
    await paid(db_session, fv, at(thursdays_ago(1), 20), "100")
    await paid(db_session, fv, at(thursdays_ago(1), 22), "50")
    await paid(db_session, fv, at(thursdays_ago(2), 21, 20), "200")  # exactly now counts
    await paid(db_session, fv, at(date(2026, 12, 18), 20), "999")  # a Friday

    usual = (await today_sales(db_session, fv.r, NOW)).usual

    assert usual is not None and usual.days == 2
    assert usual.by_now == Decimal("150.00")
    assert usual.full_day == Decimal("175.00")
    assert len(usual.hourly) == 24
    assert [usual.hourly[h] for h in (19, 20, 21, 22, 23)] == [0, 50, 150, 175, 175]


async def test_usual_takes_the_last_four_open_days_and_skips_closed_ones(db_session, fv):  # noqa: F811
    # Week 2 was closed.
    for weeks, amount in ((1, "10"), (3, "20"), (4, "30"), (5, "40"), (6, "9999")):
        await paid(db_session, fv, at(thursdays_ago(weeks), 20), amount)
    usual = (await today_sales(db_session, fv.r, NOW)).usual
    assert (usual.days, usual.full_day) == (4, Decimal("25.00"))


@pytest.mark.parametrize("weeks", [(), (1,), (1, 9)])  # nine weeks ago is too old
async def test_too_few_past_days_means_no_usual(db_session, fv, weeks):  # noqa: F811
    for w in weeks:
        await paid(db_session, fv, at(thursdays_ago(w), 20), "10")
    assert (await today_sales(db_session, fv.r, NOW)).usual is None


@pytest.mark.parametrize("tz", ["Asia/Karachi", "Asia/Dubai", "Europe/London"])
async def test_the_day_changes_at_the_venues_midnight(db_session, fv, tz):  # noqa: F811
    fv.r.timezone = tz
    zone = ZoneInfo(tz)
    await paid(db_session, fv, at(date(2026, 12, 23), 23, 59, zone), "1")
    await paid(db_session, fv, at(THU, 0, 0, zone), "2")
    got = await today_sales(db_session, fv.r, at(THU, 0, 20, zone).astimezone(UTC))
    assert got.paid_total == 2 and got.day == THU


async def test_simulated_bills_are_declared(db_session, fv):  # noqa: F811
    await paid(db_session, fv, at(THU, 20), "10")
    assert (await today_sales(db_session, fv.r, NOW)).includes_simulated is False
    for w in (1, 2):
        await paid(db_session, fv, at(thursdays_ago(w), 20), "10", source="simulated", bill_no=None)
    assert (await today_sales(db_session, fv.r, NOW)).includes_simulated is True


async def test_the_route_is_for_owners(client, db_session, fv):  # noqa: F811
    url = f"/api/restaurants/{fv.r.slug}/today"
    await as_member(client, db_session, fv.r.id, "staff")
    assert (await client.get(url)).status_code == 403
    await as_member(client, db_session, fv.r.id, "owner")
    body = (await client.get(url)).json()
    assert body["paid_total"] == "0.00" and body["usual"] is None and body["bills"] == []
    other = f"/api/restaurants/nope-{uuid.uuid4().hex[:6]}/today"
    assert (await client.get(other)).status_code == 404
```

- [ ] **Step 2: Run.** `docker compose build api-test && docker compose run --rm api-test pytest tests/test_today.py -q`. Expected: FAIL, `No module named 'src.services.today'`.

- [ ] **Step 3: Write the schema**

```python
"""GET /today: today's paid bills against a usual day of the same weekday."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel


class PaidBill(BaseModel):
    id: uuid.UUID
    # The table, or the pickup number of a counter order.
    label: str | None
    amount: Decimal
    settled_at: datetime


class UsualDay(BaseModel):
    days: int  # how many past days were averaged
    by_now: Decimal
    full_day: Decimal
    hourly: list[Decimal]  # 24 running totals, one at the end of each local hour


class TodayResponse(BaseModel):
    day: date
    weekday: str
    server_time: datetime
    timezone: str
    paid_total: Decimal
    bills: list[PaidBill]
    hourly: list[Decimal]  # running totals up to and including the current local hour
    usual: UsualDay | None
    includes_simulated: bool
    prices_include_tax: bool
```

- [ ] **Step 4: Write the service**

```python
"""What a venue has been paid today, and by this time on a usual day of the same weekday.

Money is dated by payment (settled_at) on both sides. Guests pay about an hour after ordering, so
the order-dated figures in analytics.py would make every evening look behind. Amounts are bill
subtotals: menu prices, before any service charge, the same money a table's running total shows.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from sqlalchemy import and_, or_, select

from src.models.bill import Bill
from src.models.dining_table import DiningTable
from src.schemas.today import PaidBill, TodayResponse, UsualDay
from src.services.counter import pickup_label
from src.services.tax import price_tax_factor

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from src.models.restaurant import Restaurant

WEEKS_BACK = 8
USUAL_DAYS = 4
MIN_USUAL_DAYS = 2
CENTS = Decimal("0.01")


async def today_sales(db: AsyncSession, restaurant: Restaurant, now: datetime) -> TodayResponse:
    zone = ZoneInfo(restaurant.timezone)
    local_now = now.astimezone(zone)
    today = local_now.date()
    days = [today - timedelta(weeks=w) for w in range(WEEKS_BACK + 1)]

    def midnight(d: date) -> datetime:
        return datetime.combine(d, time(0), tzinfo=zone).astimezone(UTC)

    rows = (
        await db.execute(
            select(
                Bill.id,
                Bill.subtotal,
                Bill.settled_at,
                Bill.source,
                Bill.pickup_no,
                DiningTable.label,
            )
            .outerjoin(DiningTable, DiningTable.id == Bill.table_id)
            .where(
                Bill.restaurant_id == restaurant.id,
                Bill.status == "settled",
                Bill.settled_at <= now,
                or_(
                    *(
                        and_(
                            Bill.settled_at >= midnight(d),
                            Bill.settled_at < midnight(d + timedelta(days=1)),
                        )
                        for d in days
                    )
                ),
            )
            .order_by(Bill.settled_at, Bill.id)
        )
    ).all()

    by_day: dict[date, list] = defaultdict(list)
    for row in rows:
        by_day[row.settled_at.astimezone(zone).date()].append(row)

    def taken(day_rows: list, until: time | None = None) -> Decimal:
        return sum(
            (
                r.subtotal or Decimal(0)
                for r in day_rows
                if until is None or r.settled_at.astimezone(zone).time() <= until
            ),
            Decimal(0),
        ).quantize(CENTS)

    def by_hour(day_rows: list, hours: int) -> list[Decimal]:
        return [taken(day_rows, time(h, 59, 59, 999999)) for h in range(hours)]

    mine = by_day.get(today, [])
    # A day without a paid bill was a closed day, not a zero.
    past = [by_day[d] for d in days[1:] if by_day.get(d)][:USUAL_DAYS]
    usual = None
    if len(past) >= MIN_USUAL_DAYS:
        n = len(past)
        hourly = [by_hour(p, 24) for p in past]
        usual = UsualDay(
            days=n,
            by_now=(sum(taken(p, local_now.time()) for p in past) / n).quantize(CENTS),
            full_day=(sum(taken(p) for p in past) / n).quantize(CENTS),
            hourly=[(sum(hour) / n).quantize(CENTS) for hour in zip(*hourly, strict=True)],
        )

    return TodayResponse(
        day=today,
        weekday=today.strftime("%A"),
        server_time=now,
        timezone=restaurant.timezone,
        paid_total=taken(mine),
        bills=[
            PaidBill(
                id=r.id,
                label=pickup_label(restaurant.pickup_prefix, r.pickup_no)
                if r.pickup_no
                else r.label,
                amount=(r.subtotal or Decimal(0)).quantize(CENTS),
                settled_at=r.settled_at,
            )
            for r in mine
        ],
        hourly=by_hour(mine, local_now.hour + 1),
        usual=usual,
        includes_simulated=any(
            r.source == "simulated"
            for r in [*mine, *(r for p in (past if usual else []) for r in p)]
        ),
        prices_include_tax=price_tax_factor(restaurant.tax_jurisdiction, today) != 1,
    )
```

`prices_include_tax` is the brief's own rule (`services/brief.py:390`).

- [ ] **Step 5: Write the route** and register it in `main.py` after `reviews_router`:

```python
"""Today's sales, for owners only."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.access import RestaurantAccess, owner_access
from src.database import get_db
from src.schemas.today import TodayResponse
from src.services.today import today_sales

router = APIRouter(prefix="/api/restaurants/{slug}", tags=["owner"])


@router.get(
    "/today",
    response_model=TodayResponse,
    responses={
        401: {"description": "Unauthenticated"},
        403: {"description": "Unauthorized (Owner only)"},
        404: {"description": "Restaurant not found"},
    },
)
async def get_today(
    access: RestaurantAccess = Depends(owner_access), db: AsyncSession = Depends(get_db)
) -> TodayResponse:
    """What has been paid today, bill by bill, against a usual day of the same weekday."""
    return await today_sales(db, access.restaurant, datetime.now(UTC))
```

- [ ] **Step 6: Run** the new file (PASS), then the whole API suite and the Python lint. `test_restaurant_isolation.py` finds the new route by itself.

- [ ] **Step 7: Regenerate the client.** Rebuild the stack, then:

```bash
docker compose exec -T api python scripts/export_openapi.py > packages/api-client/openapi.json
pnpm --filter api-client generate
```

- [ ] **Step 8: Commit.** `git commit -m "feat(api): today's payments against a usual weekday"`

### Task 6: The rules behind Today

**Files:** Create `apps/owner-web/src/lib/today.ts`, `today.test.ts`. Modify `apps/owner-web/src/lib/floor.ts`, `floor.test.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
// apps/owner-web/src/lib/today.test.ts
import { describe, expect, it } from "vitest";
import type { FloorTile } from "./floor";
import { barScale, compareText, minutesText, needYou, newlyPaid, tileAction, tileWords, wallOrder } from "./today";

const tile = (over: Partial<FloorTile>): FloorTile => ({
  table_id: over.label ?? "t", label: "T1", state: "free", level: "none", since: null, reason: null, reason_label: null,
  running_total: null, bill_id: null, call_id: null, sitting_open: false, waiting_for_open: false,
  pending_order_ids: [], pending_order_total: null, pending_order_items: null, ...over,
});
const rs = (n: number) => `Rs ${n}`;

describe("tiles", () => {
  it.each([
    [{ state: "free" }, "Free", "open"],
    [{ state: "seated", waiting_for_open: true }, "Guests waiting to order", "open"],
    [{ state: "seated", sitting_open: true }, "No order yet", null],
    [{ state: "ordered" }, "In the kitchen", null],
    [{ state: "served" }, "Eating", null],
    [{ state: "approval_needed" }, "First order to approve", "approve"],
    [{ state: "called", call_id: "c", reason_label: "Water, please" }, "Water, please", "done"],
    [{ state: "called", call_id: "c" }, "Waiter called", "done"],
    [{ state: "paying", bill_id: "b" }, "Wants to pay", "settle"],
    [{ state: "needs_clearing" }, "Needs clearing", "clear"],
  ] as [Partial<FloorTile>, string, string | null][])("%o reads %s", (over, words, action) => {
    expect(tileWords(tile(over))).toBe(words);
    expect(tileAction(tile(over))).toBe(action);
  });
  it("keeps tables in label order whatever their urgency", () => {
    const wall = wallOrder([tile({ label: "T10" }), tile({ label: "T2", level: "red" }), tile({ label: "F1" })]);
    expect(wall.map((t) => t.label)).toEqual(["F1", "T2", "T10"]);
  });
  it("lists the tables that need someone: red first, then the longest wait", () => {
    const list = needYou([
      tile({ label: "A", level: "amber", since: "2026-12-24T16:00:00Z" }),
      tile({ label: "B", level: "red", since: "2026-12-24T16:10:00Z" }),
      tile({ label: "C", level: "red", since: "2026-12-24T16:05:00Z" }),
      tile({ label: "D" }),
    ]);
    expect(list.map((t) => t.label)).toEqual(["C", "B", "A"]);
  });
  it("says waits in whole minutes", () => {
    expect(minutesText(59_000)).toBe("0 min");
    expect(minutesText(21 * 60_000 + 5_000)).toBe("21 min");
  });
});

describe("sales words", () => {
  const usual = (by_now: string) => ({ days: 4, by_now, full_day: "1000", hourly: [] });
  it("compares in plain words", () => {
    expect(compareText(1200, usual("1000"), "Thursday", rs)).toEqual({ text: "Rs 200 ahead of a usual Thursday", ahead: true });
    expect(compareText(700, usual("1000"), "Thursday", rs)).toEqual({ text: "Rs 300 behind a usual Thursday", ahead: false });
    expect(compareText(1020, usual("1000"), "Thursday", rs)).toEqual({ text: "About the same as a usual Thursday", ahead: false });
    expect(compareText(0, usual("0"), "Thursday", rs).text).toBe("About the same as a usual Thursday");
    expect(compareText(50, null, "Thursday", rs).text).toBe("Not enough past Thursdays to compare yet");
  });
});

describe("bricks", () => {
  it("fits the usual close and everything paid or still on the tables", () => {
    expect(barScale(700, 200, 1000)).toBeCloseTo(1100);
    expect(barScale(900, 300, 1000)).toBeCloseTo(1320);
    expect(barScale(0, 0, null)).toBe(1); // never divides by zero
  });
  it("animates only bills paid since the last look", () => {
    const bills = [{ id: "a" }, { id: "b" }];
    expect(newlyPaid(null, bills)).toEqual([]); // first load
    expect(newlyPaid(new Set(["a"]), bills)).toEqual(["b"]);
  });
});
```

- [ ] **Step 2: Run.** `pnpm --filter owner-web exec vitest run src/lib/today.test.ts`: FAIL, cannot resolve `./today`.

- [ ] **Step 3: Write `today.ts`**

```ts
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

export const minutesText = (ms: number) => `${Math.floor(ms / 60_000)} min`;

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
```

- [ ] **Step 4: Tidy `floor.ts`.** Floor will use these words too, so remove `stateLabel`, `stateIcon`, `STATES`, `waitingText`, `sortTiles`, `LEVEL_ORDER`, `levelClass` and `levelText` in Task 8, once nothing imports them. Leave them for now.

- [ ] **Step 5: Run** (PASS) and commit. `git commit -m "feat(owner): rules for the Today page"`

### Task 7: Table actions shared by Floor and Today

**Files:** Create `apps/owner-web/src/hooks/use-floor-actions.ts`, `apps/owner-web/src/components/FloorNotices.tsx`. Modify `apps/owner-web/src/app/(dashboard)/floor/page.tsx`.

This is a move, not new behaviour. The existing Floor test must pass unchanged.

- [ ] **Step 1: Write the hook** from Floor's own code (`post` to `dismissCode`):

```ts
// apps/owner-web/src/hooks/use-floor-actions.ts
import { useEffect, useState } from "react";
import { apiError } from "../lib/bill";
import type { FloorTile } from "../lib/floor";
import { useSlugRef } from "../lib/venue";

/** What staff can do to a table, for Floor and Today. `refetch` reloads the floor after every request. */
export function useFloorActions(slug: string | undefined, refetch: () => Promise<void>) {
  const slugRef = useSlugRef(slug);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // A refused "Mark cleared": the server's reason, and whether clearing anyway is allowed.
  const [refusedClear, setRefusedClear] = useState<{ table: FloorTile; message: string } | null>(null);
  // Table codes from "Open", by table id. The server returns a code only once, so it lives here until "Done".
  const [codes, setCodes] = useState<Record<string, string>>({});

  useEffect(() => {
    setActionError(null);
    setRefusedClear(null);
    setCodes({});
  }, [slug]);

  /** POST (or DELETE) and wait for the reload; null when the venue changed meanwhile or the network failed. */
  const post = async (key: string, path: string, body?: object, method = "POST"): Promise<Response | null> => {
    const forSlug = slug;
    setBusy(key);
    setActionError(null);
    setRefusedClear(null);
    try {
      const res = await fetch(`/api/restaurants/${forSlug}${path}`, {
        method,
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (slugRef.current !== forSlug) return null;
      await refetch(); // keep the buttons disabled until the page shows the result
      return res;
    } catch {
      if (slugRef.current === forSlug) setActionError("Network error. Try again.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const resolve = async (t: FloorTile) => {
    const res = await post(t.table_id, `/service-calls/${t.call_id}/resolve`);
    // 409: someone else already resolved it, which is what this tap wanted.
    if (res && !res.ok && res.status !== 409) setActionError(await apiError(res));
  };

  const clear = async (t: FloorTile, force = false) => {
    const res = await post(t.table_id, `/tables/${t.table_id}/clear`, force ? { force: true } : undefined);
    if (!res || res.ok) return;
    if (res.status === 409) setRefusedClear({ table: t, message: await apiError(res) });
    else setActionError(await apiError(res));
  };

  const openTable = async (t: FloorTile) => {
    const res = await post(t.table_id, `/tables/${t.table_id}/sitting`);
    if (!res) return;
    if (!res.ok) return setActionError(`${t.label}: ${await apiError(res)}`);
    const { code } = (await res.json()) as { code: string | null };
    if (code) setCodes((c) => ({ ...c, [t.table_id]: code }));
  };

  const closeTable = async (t: FloorTile) => {
    const res = await post(t.table_id, `/tables/${t.table_id}/sitting`, undefined, "DELETE");
    if (res && !res.ok) setActionError(`${t.label}: ${await apiError(res)}`);
  };

  // 409 means the order changed or someone else handled it: the server's words, and post() already reloads.
  const answerOrder = async (t: FloorTile, answer: "approve" | "decline") => {
    const res = await post(t.table_id, `/tables/${t.table_id}/${answer}`, { order_ids: t.pending_order_ids });
    if (res && !res.ok) setActionError(`${t.label}: ${await apiError(res)}`);
  };

  const dismissCode = (tableId: string) =>
    setCodes((c) => {
      const next = { ...c };
      delete next[tableId];
      return next;
    });

  return {
    busy, actionError, refusedClear, codes,
    resolve, clear, openTable, closeTable, answerOrder, dismissCode,
    dismissRefusal: () => setRefusedClear(null),
  };
}

export type FloorActions = ReturnType<typeof useFloorActions>;
```

- [ ] **Step 2: Write the notices**

```tsx
// apps/owner-web/src/components/FloorNotices.tsx
import React from "react";
import { Button } from "ui";
import type { FloorActions } from "../hooks/use-floor-actions";
import type { FloorTile } from "../lib/floor";

// The one refusal that clearing anyway (force) may override; an open bill must be settled first.
const NEW_GUESTS = "New guests are already seated";

/** Errors, a refused clear, and one-time table codes. Codes sit here so they never squeeze a tile. */
export function FloorNotices({ actions, tiles }: { actions: FloorActions; tiles: FloorTile[] }) {
  const { actionError, refusedClear, codes, busy } = actions;
  return (
    <div className="sticky top-2 z-30 space-y-2 empty:hidden">
      {actionError && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
          {actionError}
        </p>
      )}
      {refusedClear && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[5px] bg-warn-bg p-3 text-warn-fg">
          <span className="font-semibold">
            {refusedClear.table.label}: {refusedClear.message}
          </span>
          {refusedClear.message === NEW_GUESTS && (
            <Button disabled={busy !== null} onClick={() => actions.clear(refusedClear.table, true)}>
              Clear anyway
            </Button>
          )}
          <Button variant="outline" onClick={actions.dismissRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      {tiles
        .filter((t) => codes[t.table_id])
        .map((t) => (
          <div key={t.table_id} role="status" className="flex flex-wrap items-center gap-4 rounded-[5px] bg-paper-2 p-4">
            <span>Table code for {t.label}</span>
            <strong className="narrow text-4xl">{codes[t.table_id]}</strong>
            <span className="text-ink-muted">Tell the guests at this table.</span>
            <Button variant="outline" aria-label={`Done with code, ${t.label}`} onClick={() => actions.dismissCode(t.table_id)}>
              Done
            </Button>
          </div>
        ))}
    </div>
  );
}
```

The notices stick to the top of the screen, so a code is seen by a waiter who opened a table far down the page. The code panel leaves the tile, so `e2e/self-service.spec.ts:687` must look on the page instead. Change it in this task, and say why in the commit; the new filter also proves the panel names the right table:

```ts
    const panel = staff.getByRole("status").filter({ hasText: "Table code for T4" });
```

- [ ] **Step 3: Use both in Floor.** Delete the moved state and functions and the inline notices; keep the rest of the page as it is. Run `pnpm --filter owner-web test`: the existing "Floor approve" test passes unchanged.

- [ ] **Step 4: Commit.** `git commit -m "refactor(owner): table actions in one hook, for Floor and Today"`

### Task 8: The table tile, and Floor in the new look

**Files:** Create `apps/owner-web/src/components/TableTile.tsx`, `TableTile.test.tsx`. Modify `floor/page.tsx`, `lib/floor.ts`, `lib/floor.test.ts`.

- [ ] **Step 1: Write the failing test**

```tsx
// apps/owner-web/src/components/TableTile.test.tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FloorTile } from "../lib/floor";
import { TableTile } from "./TableTile";

afterEach(cleanup);
const base: FloorTile = {
  table_id: "t6", label: "T6", state: "paying", level: "red", since: "x", reason: null, reason_label: null,
  running_total: "7180.00", bill_id: "b", call_id: null, sitting_open: true, waiting_for_open: false,
  pending_order_ids: [], pending_order_total: null, pending_order_items: null,
};

describe("TableTile", () => {
  it("shows the state, wait and money, and hands over its action", () => {
    const onAction = vi.fn();
    render(<TableTile tile={base} currency="PKR" wait="6 min" busy={false} onAction={onAction} />);
    expect(screen.getByText("Wants to pay")).toBeTruthy();
    expect(screen.getByText("6 min")).toBeTruthy();
    expect(screen.getByText(/7,180/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Settle bill, T6" }));
    expect(onAction).toHaveBeenCalledWith("settle", base);
  });
  it("shows a first order's own total, since it is on no bill yet", () => {
    render(
      <TableTile
        tile={{ ...base, state: "approval_needed", running_total: null, pending_order_items: 3, pending_order_total: "4250.00" }}
        currency="PKR" wait={null} busy={false} onAction={() => {}}
      />,
    );
    expect(screen.getByText(/^3 items · Rs/)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run:** FAIL, cannot resolve `./TableTile`.

- [ ] **Step 3: Write it**

```tsx
// apps/owner-web/src/components/TableTile.tsx
import React from "react";
import Link from "next/link";
import { formatPrice } from "ui";
import { orderSummary, type FloorTile } from "../lib/floor";
import { tileAction, tileColour, tileWords, type TileAction } from "../lib/today";

const ACTIONS: Record<TileAction, { text: string; name: string }> = {
  open: { text: "Open", name: "Open table" },
  approve: { text: "Approve", name: "Approve" },
  done: { text: "Mark done", name: "Mark done" },
  settle: { text: "Settle bill", name: "Settle bill" },
  clear: { text: "Mark cleared", name: "Mark cleared" },
};

export function TileButton({ tile, busy, onAction }: { tile: FloorTile; busy: boolean; onAction: (a: TileAction, t: FloorTile) => void }) {
  const action = tileAction(tile);
  if (!action) return null;
  const { text, name } = ACTIONS[action];
  return (
    <button
      type="button"
      aria-label={`${name}, ${tile.label}`}
      disabled={busy}
      onClick={() => onAction(action, tile)}
      className={action === "open" && tile.level === "none" ? "btn-quiet" : "btn-tile"}
    >
      {text}
    </button>
  );
}

export interface TableTileProps {
  tile: FloorTile;
  currency: string;
  /** "6 min" in this state, or null when the server gives no start. */
  wait: string | null;
  busy: boolean;
  onAction: (action: TileAction, tile: FloorTile) => void;
  /** Today links the name to Floor; Floor shows it plain. */
  nameHref?: string;
  /** Floor's extra buttons. */
  children?: React.ReactNode;
}

/** One table on the wall. */
export function TableTile({ tile: t, currency, wait, busy, onAction, nameHref, children }: TableTileProps) {
  const money =
    t.state === "approval_needed" && t.pending_order_items !== null && t.pending_order_total !== null
      ? orderSummary(t.pending_order_items, formatPrice(Number(t.pending_order_total), currency))
      : t.running_total !== null
        ? formatPrice(Number(t.running_total), currency)
        : null;
  return (
    <div data-table={t.label} className={`flex h-full min-h-[178px] flex-col p-3 transition-colors duration-200 ${tileColour(t)}`}>
      <div className="flex items-start justify-between gap-2">
        {nameHref ? (
          <Link href={nameHref} className="narrow text-[42px] leading-none">
            {t.label}
          </Link>
        ) : (
          <span className="narrow text-[42px] leading-none">{t.label}</span>
        )}
        {wait && <span className="whitespace-nowrap">{wait}</span>}
      </div>
      <p className="mt-1.5 font-medium">{tileWords(t)}</p>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-3">
        {money && <span className="narrow text-[19px]">{money}</span>}
        <TileButton tile={t} busy={busy} onAction={onAction} />
      </div>
      {children}
    </div>
  );
}
```

- [ ] **Step 4: Rebuild Floor's list.** Title and notices stay. `const tiles = data ? wallOrder(data.floor.tiles) : []`. The subtitle becomes "Every table. Red needs someone now, amber soon." The list:

```tsx
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-[3px] overflow-hidden rounded-lg">
          {tiles.map((t) => (
            <li key={t.table_id}>
              <TableTile
                tile={t}
                currency={currency}
                wait={data && t.since ? minutesText(elapsed(t.since, data.floor.server_time, now, data.loadedAt)) : null}
                busy={actions.busy !== null}
                onAction={onAction}
              >
                {(t.state === "approval_needed" || (t.bill_id && t.state !== "paying") || t.sitting_open) && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4">
                    {t.state === "approval_needed" && (
                      <button type="button" aria-label={`Not now, ${t.label}`} disabled={actions.busy !== null}
                        onClick={() => actions.answerOrder(t, "decline")} className="min-h-11 font-semibold underline underline-offset-4">
                        Not now
                      </button>
                    )}
                    {t.bill_id && t.state !== "paying" && (
                      <Link href={`/bills?bill=${t.bill_id}`} aria-label={`Open bill, ${t.label}`}
                        className="flex min-h-11 items-center font-semibold underline underline-offset-4">
                        Open bill
                      </Link>
                    )}
                    {t.sitting_open && !t.bill_id && (
                      <button type="button" aria-label={`Close table, ${t.label}`} disabled={actions.busy !== null}
                        onClick={() => actions.closeTable(t)} className="min-h-11 font-semibold underline underline-offset-4">
                        Close table
                      </button>
                    )}
                  </div>
                )}
              </TableTile>
            </li>
          ))}
        </ul>
```

with

```tsx
  const onAction = (action: TileAction, t: FloorTile) => {
    if (action === "open") void actions.openTable(t);
    else if (action === "approve") void actions.answerOrder(t, "approve");
    else if (action === "done") void actions.resolve(t);
    else if (action === "clear") void actions.clear(t);
    else router.push(`/bills?bill=${t.bill_id}`);
  };
```

"Close table" was a disabled button with "Settle the bill first" beside it while a bill was open. It now appears only when it can be used. No test uses the hint; `self-service` 544, 587 and 613 use the button in states where it still behaves the same.

The stale notice becomes: `Not updating. Last updated {clock} ` using `new Date(data.loadedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })`, class `rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg`, still `role="status"`.

- [ ] **Step 5: Remove what is now unused** from `lib/floor.ts` (list in Task 6, Step 4) and its tests. The tests for those words and that order moved to `today.test.ts`; say so in the commit. Extend the page test mock of `next/navigation` with `useRouter: () => ({ push: vi.fn() })`.

- [ ] **Step 6: Run** tests, lint and `tsc`. Look at Floor at three widths with a table in every state (use the demo stack: open, order, call, pay, settle).

- [ ] **Step 7: Commit.** `git commit -m "feat(owner): Floor as a wall of table tiles"`

### Task 9: The bill sheet on its own

**Files:** Create `apps/owner-web/src/components/BillSheet.tsx`, `BillSheet.test.tsx`. Modify `bills/page.tsx`, `lib/bill.ts`, `lib/bill.test.ts`.

This handles money. Move the code; do not rewrite it.

- [ ] **Step 1: Write a guard test first,** against the new component's interface:

```tsx
// apps/owner-web/src/components/BillSheet.test.tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BillDetail } from "../lib/bill";
import { BillSheet } from "./BillSheet";

vi.mock("../lib/venue", () => ({ useSlugRef: (slug: string) => ({ current: slug }) }));

beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const bill = (total: string): BillDetail => ({
  id: "b1", bill_no: 12, table_label: "T6", status: "open", opened_at: "2026-12-24T15:00:00Z", order_count: 1, subtotal: "60.00",
  bill_requested_at: null, claim: null, cancelled_at: null, cancel_reason: null, lines: [], preview_standard: null, preview_digital: null,
  payment_method: null, payment_reference: null, tax_jurisdiction: "PB", tax_pricing: null, service_charge_rate: "0", service_charge_amount: "0",
  tax_rate: null, tax_amount: null, total: null, settled_at: null, restaurant_name: "Angeethi House", restaurant_city: "Lahore",
  restaurant_timezone: "Asia/Karachi", currency: "PKR",
  methods: [{ method: "cash", label: "Cash", payment_class: "standard", tax_rate: "0.16", tax_amount: "9.60", total, tax_included: false }],
  amount_due_after_claim: null, reused_reference_bill_no: null, reused_reference_open_bill_no: null, orders: [],
  settled_by_name: null, cancelled_by_name: null,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function open(settleReply: Response) {
  const onSettled = vi.fn();
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return settleReply;
    }
    return json(bill("69.60"));
  }));
  render(<BillSheet slug="v" billId="b1" version={0} onClose={() => {}} onChanged={() => {}} onSettled={onSettled} />);
  return { onSettled, calls };
}

describe("BillSheet", () => {
  it("settles with the method and total that were on screen", async () => {
    const { onSettled, calls } = open(json({}));
    const confirm = await screen.findByRole("button", { name: "Confirm received" });
    await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/restaurants/v/bills/b1/settle");
    expect(calls[0].body).toMatchObject({ payment_method: "cash", expected_method: "cash", expected_total: "69.60" });
  });
  it("shows the fresh bill and does not finish when the total has changed", async () => {
    const { onSettled } = open(json({ detail: "Bill changed", bill: bill("139.20") }, 409));
    const confirm = await screen.findByRole("button", { name: "Confirm received" });
    await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
    fireEvent.click(confirm);
    expect(await screen.findByText("The bill changed — check the new total")).toBeTruthy();
    expect(onSettled).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run:** FAIL, cannot resolve `./BillSheet`.

- [ ] **Step 3: Move the code.** Frame of the new component:

```tsx
"use client";

export interface BillSheetProps {
  slug: string | undefined;
  /** The bill to show, or null when closed. */
  billId: string | null;
  /** Raise it when a bill event arrives: the open sheet reloads its bill. */
  version: number;
  onClose: () => void;
  /** Something about this bill changed (void, or a refused settle): reload the list behind it. */
  onChanged: () => void;
  onSettled: (bill: BillDetail) => void;
}

/** View, settle and void one bill. Settling always sends the method and total that were on screen. */
export function BillSheet({ slug, billId, version, onClose, onChanged, onSettled }: BillSheetProps) {
```

From `bills/page.tsx` move, unchanged unless listed:
- state `detail`, `method`, `reference`, `acknowledged`, `serviceOn`, `serviceAckKey`, `refusedReference`, `error`, `notice`, `busy`, and the five `void*` states; refs `selectedId`, `shown`, `touched`; `slugRef`; `printHref`; constants `NEEDS_REFERENCE`, `BILL_CHANGED`
- functions `show`, `loadDetail`, `settle`, `openVoid`, `sendVoid`
- derived values from `payable` to `sheetTitle`, except `timeZone`, `currency`, `bills`, `justCollected`
- the first two `<Sheet>` blocks (bill, void)

Changes while moving:
- `select(id)` becomes an effect; the caller now decides which bill is open:

```tsx
  useEffect(() => {
    selectedId.current = billId;
    if (!billId) return;
    shown.current = null;
    touched.current = false;
    setDetail(null);
    setError(null);
    setNotice(null);
    setMethod("cash");
    setReference("");
    setServiceOn(true);
    setServiceAckKey(null);
    setAcknowledged(false);
    setRefusedReference(false);
    setVoidTarget(null);
    void loadDetail(billId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new bill starts a fresh form
  }, [billId, slug]);

  useEffect(() => {
    if (version > 0 && billId) void loadDetail(billId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload the open bill on bill events only
  }, [version]);
```

- in `settle`, the `if (res.ok)` branch is only `onSettled(detail); return;`
- every `void refetch()` in the moved functions becomes `onChanged()`
- the bill `<Sheet>` takes `open={billId !== null}` and `onClose={onClose}`
- restyle: the big total uses `narrow text-[40px]`; `font-serif` and `font-mono` go; `rounded-xl border border-danger-fg` boxes become `rounded-[5px] bg-danger-bg`; inputs use `field`

- [ ] **Step 4: Share the event list.** Move `RELOAD_EVENTS` to `lib/bill.ts` behind one function, with a test beside the others in `bill.test.ts`:

```ts
/** A kitchen-stream message that can change an open bill. Keepalives are not JSON. */
export function isBillEvent(data: string): boolean {
  try {
    return RELOAD_EVENTS.has(JSON.parse(data).event);
  } catch {
    return false;
  }
}
```

```ts
  it("spots messages that can change a bill", () => {
    expect(isBillEvent('{"event":"bill_settled"}')).toBe(true);
    expect(isBillEvent('{"event":"heartbeat"}')).toBe(false);
    expect(isBillEvent("ping")).toBe(false);
  });
```

- [ ] **Step 5: Use it on Bills**

```tsx
  const [billId, setBillId] = useState<string | null>(null);
  const [billVersion, setBillVersion] = useState(0);
  // in useSse: onMessage: (e) => { if (isBillEvent(e.data)) setBillVersion((v) => v + 1); }
  // the /bills?bill= link: if (id) setBillId(id);
  // every select(b.id) becomes setBillId(b.id)

      <BillSheet
        slug={slug}
        billId={billId}
        version={billVersion}
        onClose={() => setBillId(null)}
        onChanged={() => void refetch()}
        onSettled={(bill) => {
          if (bill.pickup_label) {
            // Counter: stay on the queue; the order now goes to the kitchen.
            setBillId(null);
            void refetch();
          } else router.push(`/bills/${bill.id}/print?venue=${encodeURIComponent(slug ?? "")}`);
        }}
      />
```

- [ ] **Step 6: Run** owner tests, lint, `tsc`. Rebuild and run the money browser tests, which must pass with no edits: `pnpm exec playwright test e2e/self-service.spec.ts e2e/new-venues.spec.ts`. (Known: story 5 of `self-service` fails on a dev database holding an old order "K-002". `docker compose --profile edge --profile test down -v` then a fresh `up` clears it; the dev data is synthetic.)

- [ ] **Step 7: Commit.** `git commit -m "refactor(owner): the bill sheet as its own component"`

### Task 10: The brick bar

**Files:** Create `apps/owner-web/src/components/BrickBar.tsx`, `BrickBar.test.tsx`.

- [ ] **Step 1: Write the failing test**

```tsx
// apps/owner-web/src/components/BrickBar.test.tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { FloorTile } from "../lib/floor";
import type { TodaySales } from "../lib/today";
import { BrickBar } from "./BrickBar";

const tile = (label: string, level: FloorTile["level"], total: string | null): FloorTile => ({
  table_id: label, label, state: "ordered", level, since: null, reason: null, reason_label: null, running_total: total,
  bill_id: null, call_id: null, sitting_open: true, waiting_for_open: false, pending_order_ids: [], pending_order_total: null, pending_order_items: null,
});
const sales = (ids: string[], usual = true): TodaySales => ({
  day: "2026-12-24", weekday: "Thursday", server_time: "", timezone: "Asia/Karachi", paid_total: String(ids.length * 100),
  bills: ids.map((id) => ({ id, label: id.toUpperCase(), amount: "100.00", settled_at: "" })), hourly: [],
  usual: usual ? { days: 4, by_now: "150.00", full_day: "1000.00", hourly: [] } : null,
  includes_simulated: false, prices_include_tax: false,
});
const animate = vi.fn();
const box = { left: 0, top: 0, width: 100, height: 100 } as DOMRect; // jsdom measures everything as 0
beforeEach(() => { vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(box); });
afterEach(() => { cleanup(); animate.mockClear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("BrickBar", () => {
  it("lays paid bills first, then money on the tables, to scale", () => {
    render(<BrickBar sales={sales(["a", "b"])} tiles={[tile("T3", "red", "200.00"), tile("T9", "none", null)]} currency="PKR" />);
    const bricks = screen.getAllByTestId("brick");
    expect(bricks.map((b) => b.textContent)).toEqual(["A", "B", "T3"]);
    expect(parseFloat(bricks[0].style.width)).toBeCloseTo((100 / 1100) * 100, 1);
    expect(bricks[2].className).toContain("bg-now");
    expect(screen.getByRole("img").getAttribute("aria-label")).toMatch(/2 bills.*still on the tables.*usual Thursday/);
  });
  it("shows no markers without a usual day", () => {
    render(<BrickBar sales={sales(["a"], false)} tiles={[]} currency="PKR" />);
    expect(screen.queryByText(/Usual/)).toBeNull();
  });
  it("drops the 'by now' words when they would run into 'usual close'", () => {
    const late = sales(["a"]);
    late.usual!.by_now = "950.00";
    render(<BrickBar sales={late} tiles={[]} currency="PKR" />);
    expect(screen.queryByText("Usual by now")).toBeNull();
    expect(screen.getByText("Usual close")).toBeTruthy();
  });
  it("uses finer joints when there are many bricks", () => {
    render(<BrickBar sales={sales(Array.from({ length: 80 }, (_, i) => `b${i}`))} tiles={[]} currency="PKR" />);
    expect(screen.getAllByTestId("brick")[0].className).not.toContain("border-r-2");
  });
  it("moves a tile into the bar only for a bill paid while watching", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    const wall = <div data-table="C" />;
    const { rerender } = render(<>{wall}<BrickBar sales={sales(["a"])} tiles={[]} currency="PKR" /></>);
    expect(animate).not.toHaveBeenCalled();
    rerender(<>{wall}<BrickBar sales={sales(["a", "c"])} tiles={[]} currency="PKR" /></>);
    expect(animate).toHaveBeenCalledTimes(1);
  });
  it("keeps still when the visitor asked for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    const { rerender } = render(<><div data-table="C" /><BrickBar sales={sales(["a"])} tiles={[]} currency="PKR" /></>);
    rerender(<><div data-table="C" /><BrickBar sales={sales(["a", "c"])} tiles={[]} currency="PKR" /></>);
    expect(animate).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run:** FAIL.

- [ ] **Step 3: Write it**

```tsx
// apps/owner-web/src/components/BrickBar.tsx
"use client";

import React, { useLayoutEffect, useRef } from "react";
import { formatPrice } from "ui";
import type { FloorTile } from "../lib/floor";
import { barScale, newlyPaid, wallOrder, type TodaySales } from "../lib/today";

const MOVE_MS = 600;

/** Tonight's sales, one brick per paid bill, then what is still on the tables. */
export function BrickBar({ sales, tiles, currency }: { sales: TodaySales; tiles: FloorTile[]; currency: string }) {
  const bar = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const money = (n: number) => formatPrice(n, currency);

  const onTables = wallOrder(tiles).filter((t) => Number(t.running_total) > 0);
  const paid = Number(sales.paid_total);
  const waiting = onTables.reduce((sum, t) => sum + Number(t.running_total), 0);
  const usualClose = sales.usual ? Number(sales.usual.full_day) : null;
  const usualNow = sales.usual ? Number(sales.usual.by_now) : null;
  const scale = barScale(paid, waiting, usualClose);
  const pct = (amount: number) => `${((amount / scale) * 100).toFixed(3)}%`;

  // A bill paid while we watch: its brick starts where the table's tile is and travels into the bar.
  useLayoutEffect(() => {
    const fresh = newlyPaid(seen.current, sales.bills);
    seen.current = new Set(sales.bills.map((b) => b.id));
    if (!fresh.length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const id of fresh) {
      const label = sales.bills.find((b) => b.id === id)?.label;
      const brick = bar.current?.querySelector<HTMLElement>(`[data-bill="${id}"]`);
      const tile = [...document.querySelectorAll<HTMLElement>("[data-table]")].find(
        (el) => el.dataset.table === label && el.getBoundingClientRect().width > 0, // Today also holds a hidden phone or desktop copy
      );
      if (!brick || !tile) continue;
      const from = tile.getBoundingClientRect();
      const to = brick.getBoundingClientRect();
      const sx = from.width / (to.width || 1);
      const sy = from.height / (to.height || 1);
      brick.animate(
        [
          { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${sx}, ${sy})`, zIndex: 20 },
          { transform: "none", zIndex: 20 },
        ],
        { duration: MOVE_MS, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
    }
  }, [sales.bills]);

  const description =
    `${money(paid)} paid on ${sales.bills.length} ${sales.bills.length === 1 ? "bill" : "bills"}. ` +
    `${money(waiting)} still on the tables.` +
    (sales.usual ? ` A usual ${sales.weekday} has ${money(usualNow!)} by now and ${money(usualClose!)} by closing.` : "");

  const joint = sales.bills.length + onTables.length > 40 ? "border-r" : "border-r-2";
  const brick = `@container relative grid shrink-0 origin-top-left place-items-center border-paper ${joint}`;
  // Late in the evening the two markers meet: keep both lines, name only the close.
  const crowded = sales.usual ? (usualClose! - usualNow!) / scale < 0.3 : false;
  // The name appears only where the brick is wide enough to hold it.
  const name = "narrow hidden whitespace-nowrap text-base @min-[34px]:block";

  return (
    <div role="img" aria-label={description} className="relative pt-7">
      <div ref={bar} aria-hidden="true" className="flex h-11 rounded-md bg-paper-2 sm:h-[58px]">
        {sales.bills.map((b) => (
          <div key={b.id} data-testid="brick" data-bill={b.id} style={{ width: pct(Number(b.amount)) }} className={`${brick} bg-terracotta text-cream first:rounded-l-md`}>
            <span className={name}>{b.label}</span>
          </div>
        ))}
        {onTables.map((t) => (
          <div
            key={t.table_id}
            data-testid="brick"
            style={{ width: pct(Number(t.running_total)) }}
            className={`${brick} ${t.level === "red" ? "bg-now text-cream" : t.level === "amber" ? "bg-soon text-soon-ink" : "bg-busy text-terracotta"}`}
          >
            <span className={name}>{t.label}</span>
          </div>
        ))}
      </div>
      {sales.usual && (
        <div aria-hidden="true" className="text-[13px] font-semibold">
          <Marker left={pct(usualNow!)} text={crowded ? "" : "Usual by now"} long={crowded ? "" : `Usual ${sales.weekday} by now`} />
          <Marker left={pct(usualClose!)} text="Usual close" long={`Usual close, ${money(usualClose!)}`} dashed />
        </div>
      )}
    </div>
  );
}

/** A post above the bar. Its label sits on the side with room, so it is never cut off at either end. */
function Marker({ left, text, long, dashed = false }: { left: string; text: string; long: string; dashed?: boolean }) {
  const side = parseFloat(left) < 25 ? "left-2" : "right-2";
  return (
    <span style={{ left }} className={`absolute top-0 h-7 border-l-2 ${dashed ? "border-dashed border-ink-muted text-ink-muted" : "border-ink"}`}>
      <span className={`absolute top-0 whitespace-nowrap ${side}`}>
        <span className="sm:hidden">{text}</span>
        <span className="hidden sm:inline">{long}</span>
      </span>
    </span>
  );
}
```

- [ ] **Step 4: Run** (PASS) and commit. `git commit -m "feat(owner): the brick bar"`

### Task 11: The Today page

**Files:** Replace `apps/owner-web/src/app/(dashboard)/page.tsx`. Create `apps/owner-web/src/app/(dashboard)/page.test.tsx`.

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { FloorTile } from "../../lib/floor";
import TodayPage from "./page";

const { state, venueValue } = vi.hoisted(() => ({
  state: { fetchState: null as null | (() => Promise<unknown>), data: null as unknown },
  venueValue: { venue: { slug: "v", currency: "PKR", role: "owner" } },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../lib/venue", () => ({ useVenue: () => venueValue, useSlugRef: () => ({ current: "v" }) }));
vi.mock("../../components/BillSheet", () => ({ BillSheet: () => null }));
vi.mock("../../hooks/use-sse", () => ({
  useSse: (o: { fetchState: () => Promise<unknown> }) => {
    const [data, setData] = React.useState<unknown>(null);
    React.useEffect(() => { void o.fetchState().then(setData); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    state.fetchState = o.fetchState;
    return { data, error: null, refetch: async () => {} };
  },
}));

const tile = (over: Partial<FloorTile>): FloorTile => ({
  table_id: over.label!, label: "", state: "ordered", level: "none", since: null, reason: null, reason_label: null, running_total: null,
  bill_id: null, call_id: null, sitting_open: true, waiting_for_open: false, pending_order_ids: [], pending_order_total: null, pending_order_items: null, ...over,
});
const floor = {
  tiles: [tile({ label: "T2" }), tile({ label: "T1", state: "free", sitting_open: false }), tile({ label: "T6", state: "paying", level: "red", bill_id: "b", running_total: "7180.00" })],
  counts: { red: 1, amber: 0 }, thresholds: {}, server_time: "2026-12-24T16:20:00Z", service_extra_label: null, pay_forward_balance: 0,
};
const sales = {
  day: "2026-12-24", weekday: "Thursday", server_time: "2026-12-24T16:20:00Z", timezone: "Asia/Karachi", paid_total: "71840.00",
  bills: [{ id: "x", label: "T1", amount: "71840.00", settled_at: "2026-12-24T15:00:00Z" }], hourly: [],
  usual: { days: 4, by_now: "64540.00", full_day: "97500.00", hourly: [] }, includes_simulated: false, prices_include_tax: false,
};
const asked: string[] = [];
function serve(over: Record<string, Response> = {}) {
  asked.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = url.replace("/api/restaurants/v", "");
    asked.push(path);
    return over[path] ?? new Response(JSON.stringify(
      path === "/floor" ? floor : path === "/today" ? sales : path === "/reviews" ? { timezone: "UTC", reviews: [] } : { orders: [] },
    ));
  }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); venueValue.venue.role = "owner"; });

describe("Today", () => {
  it("leads with sales, the comparison and the room", async () => {
    serve();
    render(<TodayPage />);
    expect(await screen.findByText(/71,840/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Thursday 24 December");
    expect(screen.getByText(/7,300 ahead of a usual Thursday/)).toBeTruthy();
    expect(screen.getByText(/2 of 3 tables busy/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
  });
  it("keeps the room when sales fail", async () => {
    serve({ "/today": new Response("{}", { status: 500 }) });
    render(<TodayPage />);
    expect(await screen.findByText("Couldn't load sales. Trying again.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Tables" })).toBeTruthy();
  });
  it("never asks for sales or reviews as staff", async () => {
    venueValue.venue.role = "staff";
    serve();
    render(<TodayPage />);
    await screen.findByRole("region", { name: "Tables" });
    expect(asked).not.toContain("/today");
    expect(asked).not.toContain("/reviews");
    await waitFor(() => expect(screen.queryByText(/still on the tables/)).toBeNull());
  });
});
```

- [ ] **Step 2: Run:** FAIL (the old page renders "Orders Stream").

- [ ] **Step 3: Write the page**

```tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatPrice } from "ui";
import { BillSheet } from "../../components/BillSheet";
import { BrickBar } from "../../components/BrickBar";
import { FloorNotices } from "../../components/FloorNotices";
import { TableTile, TileButton } from "../../components/TableTile";
import { useFloorActions } from "../../hooks/use-floor-actions";
import { useSse } from "../../hooks/use-sse";
import { apiError, isBillEvent } from "../../lib/bill";
import { elapsed, isStale, type FloorResponse, type FloorTile } from "../../lib/floor";
import {
  compareText, minutesText, needYou, tileColour, tileWords, wallOrder, type TileAction, type TodaySales,
} from "../../lib/today";
import { useVenue } from "../../lib/venue";

interface KitchenOrder {
  id: string;
  status: string;
  placed_at: string;
  table_label?: string | null;
  pickup_label?: string | null;
  pay_forward?: boolean;
  items: { quantity: number; kitchen_name: string; option_label?: string | null }[];
}
interface Review {
  stars: number;
  comment: string | null;
  created_at: string;
  table_label: string | null;
}
interface Loaded {
  floor: FloorResponse;
  /** null: couldn't be loaded this time. undefined: not for staff. */
  sales: TodaySales | null | undefined;
  kitchen: KitchenOrder[] | null;
  loadedAt: number;
}

const KITCHEN_ROWS = 5;
const REVIEW_ROWS = 3;

const dayTitle = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(",", "");
const clock = (ms: number, timeZone?: string) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });

export default function TodayPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const owner = venue?.role === "owner";
  const currency = venue?.currency ?? "PKR";
  const money = (n: number) => formatPrice(n, currency);
  const [now, setNow] = useState(() => Date.now());
  const [billId, setBillId] = useState<string | null>(null);
  const [billVersion, setBillVersion] = useState(0);

  // One load for the whole page, so a table and its brick always change together.
  const load = useCallback(async (): Promise<Loaded> => {
    const part = async <T,>(path: string): Promise<T | null> => {
      try {
        const res = await fetch(`/api/restaurants/${slug}${path}`);
        return res.ok ? ((await res.json()) as T) : null;
      } catch {
        return null;
      }
    };
    const floorRequest = fetch(`/api/restaurants/${slug}/floor`);
    const [res, sales, kitchen] = await Promise.all([
      floorRequest,
      owner ? part<TodaySales>("/today") : undefined,
      part<{ orders: KitchenOrder[] }>("/kitchen/orders"),
    ]);
    if (!res.ok) throw new Error(await apiError(res));
    return { floor: (await res.json()) as FloorResponse, sales, kitchen: kitchen?.orders ?? null, loadedAt: Date.now() };
  }, [slug, owner]);

  const { data, error, refetch } = useSse<Loaded>({
    url: slug ? `/api/restaurants/${slug}/kitchen/stream` : null,
    enabled: Boolean(slug),
    fetchState: load,
    onMessage: (e) => {
      if (isBillEvent(e.data)) setBillVersion((v) => v + 1);
    },
  });
  const actions = useFloorActions(slug, refetch);

  useEffect(() => {
    if (!slug) return;
    const reload = setInterval(() => void refetch(), 30_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(reload);
      clearInterval(tick);
    };
  }, [slug, refetch]);

  const onAction = (action: TileAction, t: FloorTile) => {
    if (action === "open") void actions.openTable(t);
    else if (action === "approve") void actions.answerOrder(t, "approve");
    else if (action === "done") void actions.resolve(t);
    else if (action === "clear") void actions.clear(t);
    else setBillId(t.bill_id);
  };

  if (!data) {
    return error ? (
      <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
        {error.message}
      </p>
    ) : (
      <div role="status" aria-label="Loading today" className="space-y-5">
        <div className="h-16 w-72 rounded-lg bg-paper-2" />
        <div className="grid grid-cols-2 gap-[3px] overflow-hidden rounded-lg md:grid-cols-4">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="h-[178px] bg-paper-2" />
          ))}
        </div>
      </div>
    );
  }

  const { floor, sales, kitchen } = data;
  const tiles = wallOrder(floor.tiles);
  const need = needYou(floor.tiles);
  const others = tiles.filter((t) => t.level === "none");
  const busyTables = tiles.filter((t) => t.state !== "free" && t.state !== "needs_clearing").length;
  const onTables = tiles.reduce((sum, t) => sum + Number(t.running_total ?? 0), 0);
  const serverNow = Date.parse(floor.server_time) + (now - data.loadedAt);
  const wait = (t: FloorTile) => (t.since ? minutesText(elapsed(t.since, floor.server_time, now, data.loadedAt)) : null);
  const compare = sales ? compareText(Number(sales.paid_total), sales.usual, sales.weekday, money) : null;
  const cooking = kitchen?.filter((o) => o.status === "placed") ?? [];
  const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: sales?.timezone }).format(serverNow);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-3.5">
        <h1 className="text-[26px] leading-tight">{dayTitle(sales?.day ?? localDay)}</h1>
        <p className="text-ink-muted">
          {clock(serverNow, sales?.timezone)}, {busyTables} of {tiles.length} tables busy
        </p>
      </div>

      {isStale(now - data.loadedAt) && (
        <p role="status" className="rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
          Not updating. Last updated {clock(data.loadedAt)}
        </p>
      )}
      <FloorNotices actions={actions} tiles={tiles} />

      {sales === null && <p role="status">Couldn&apos;t load sales. Trying again.</p>}
      {sales && compare && (
        <section aria-label="Sales today" className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <span className="narrow text-[40px] leading-none">{money(Number(sales.paid_total))}</span>
            <span className={`text-[17px] font-semibold ${compare.ahead ? "text-good" : ""}`}>{compare.text}</span>
            <span className="text-ink-muted sm:ml-auto">
              <b className="narrow text-ink">{money(onTables)}</b> still on the tables
            </span>
          </div>
          {sales.bills.length === 0 && <p className="text-ink-muted">No bills paid yet today</p>}
          <BrickBar key={`${slug}:${sales.day}`} sales={sales} tiles={tiles} currency={currency} />
          <p className="pt-1 text-[13px] text-ink-muted">
            Money paid today{sales.prices_include_tax ? ", incl. VAT" : ""}, before any service charge.
            {sales.includes_simulated && " Simulated data: some of these bills are demo bills, not real sales."}
          </p>
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_304px]">
        {tiles.length === 0 ? (
          <p>
            {owner ? <Link href="/tables" className="btn-quiet">Add your tables</Link> : "No tables yet."}
          </p>
        ) : (
          <section aria-label="Tables">
            <ul className="hidden grid-cols-3 gap-[3px] overflow-hidden rounded-lg md:grid xl:grid-cols-4">
              {tiles.map((t) => (
                <li key={t.table_id}>
                  <TableTile tile={t} currency={currency} wait={wait(t)} busy={actions.busy !== null} onAction={onAction} nameHref="/floor" />
                </li>
              ))}
            </ul>
            <div className="space-y-5 md:hidden">
              {need.length > 0 && (
                <div>
                  <h2 className="mb-2 text-[19px]">{need.length === 1 ? "1 table needs you" : `${need.length} tables need you`}</h2>
                  <ul className="space-y-[3px] overflow-hidden rounded-lg">
                    {need.map((t) => (
                      <li key={t.table_id} data-table={t.label} className={`grid min-h-[76px] grid-cols-[64px_1fr_auto] items-center gap-3 p-3 ${tileColour(t)}`}>
                        <span className="narrow text-4xl">{t.label}</span>
                        <span className="leading-tight">
                          <b className="block">{tileWords(t)}</b>
                          {[
                            t.pending_order_total ?? t.running_total ? money(Number(t.pending_order_total ?? t.running_total)) : null,
                            wait(t),
                          ].filter(Boolean).join(", ")}
                        </span>
                        {t.state === "ordered" || (t.state === "seated" && !t.waiting_for_open) ? (
                          <Link href={t.state === "ordered" ? "/kitchen" : "/floor"} className="btn-tile grid place-items-center">
                            {t.state === "ordered" ? "Kitchen" : "Floor"}
                          </Link>
                        ) : (
                          <TileButton tile={t} busy={actions.busy !== null} onAction={onAction} />
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {others.length > 0 && (
                <div>
                  <h2 className="mb-2 text-[17px]">{need.length ? "The other tables" : "All tables"}</h2>
                  <ul className="grid grid-cols-4 gap-[3px] overflow-hidden rounded-lg">
                    {others.map((t) => (
                      <li key={t.table_id} data-table={t.label}>
                        <Link href="/floor" className={`block h-full min-h-16 p-2 text-[12.5px] leading-tight ${tileColour(t)}`}>
                          <span className="narrow block text-[21px]">{t.label}</span>
                          {tileWords(t)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        )}

        <aside className="space-y-6">
          <section>
            <h2 className="mb-1.5 text-[17px]">In the kitchen</h2>
            {kitchen === null ? (
              <p className="text-ink-muted">Couldn&apos;t load the kitchen. Trying again.</p>
            ) : cooking.length === 0 ? (
              <p className="text-ink-muted">Nothing cooking right now.</p>
            ) : (
              <ul>
                {cooking.slice(0, KITCHEN_ROWS).map((o) => (
                  <li key={o.id} className="border-t border-line py-2.5">
                    <p className="flex justify-between font-semibold">
                      <span>{o.pay_forward ? "Shared chai" : (o.pickup_label ?? o.table_label ?? "Takeaway")}</span>
                      <span>{minutesText(Math.max(0, serverNow - Date.parse(o.placed_at)))}</span>
                    </p>
                    <p className="text-ink-muted">
                      {o.items.map((i) => `${i.quantity} ${i.kitchen_name}${i.option_label ? ` (${i.option_label})` : ""}`).join(", ")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {cooking.length > KITCHEN_ROWS && (
              <Link href="/kitchen" className="btn-quiet inline-flex items-center">
                {cooking.length - KITCHEN_ROWS} more
              </Link>
            )}
          </section>
          {owner && <NewestReviews key={slug} slug={slug!} />}
        </aside>
      </div>

      <BillSheet
        slug={slug}
        billId={billId}
        version={billVersion}
        onClose={() => setBillId(null)}
        onChanged={() => void refetch()}
        onSettled={() => {
          setBillId(null);
          void refetch(); // the new brick arrives with this load
        }}
      />
    </div>
  );
}

/** Loads by itself: a review never holds up the room. */
function NewestReviews({ slug }: { slug: string }) {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    fetch(`/api/restaurants/${slug}/reviews`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { reviews: Review[] };
        if (live) setReviews(body.reviews.slice(0, REVIEW_ROWS));
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [slug, attempt]);

  return (
    <section>
      <h2 className="mb-1.5 text-[17px]">Newest reviews</h2>
      {failed ? (
        <p>
          Couldn&apos;t load reviews.{" "}
          <button type="button" className="btn-quiet" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : reviews === null ? (
        <p className="text-ink-muted">Loading…</p>
      ) : reviews.length === 0 ? (
        <p className="text-ink-muted">No reviews yet. Guests can leave one after they pay.</p>
      ) : (
        <ul>
          {reviews.map((r) => (
            <li key={r.created_at} className="border-t border-line py-2.5">
              <p className="flex justify-between font-semibold">
                <span>{r.stars === 1 ? "1 star" : `${r.stars} stars`}</span>
                <span>{r.table_label}</span>
              </p>
              {r.comment && (
                <p dir="auto" className="line-clamp-2 break-words text-ink-muted">
                  {r.comment}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

`owner` changes from false to true when the venue loads; `useSse` keeps the latest `fetchState`, and the stream starts only once `slug` is known, so the first load already has the right role.

- [ ] **Step 4: Run** tests, lint, `tsc`. Then rebuild and watch it live with `LLM_PROVIDER=mock`: order at T1 from a phone page, approve, ask to pay, settle from Today with cash. Confirm the tile travels, the total rises by exactly the bill's subtotal, and the tile turns to "Needs clearing". Repeat with reduced motion on. Take screenshots at 1440, 768 and 390.

- [ ] **Step 5: Commit.** `git commit -m "feat(owner): the Today page replaces Live orders"`

---

## Stage 3: Bills and kitchen

### Task 12: Bills

**Files:** Modify `apps/owner-web/src/app/(dashboard)/bills/page.tsx`.

- [ ] **Step 1: Restyle, keeping every accessible name.** Tab lists become one quiet group each: wrapper `flex gap-1 rounded-md bg-paper-2 p-1`, tab `min-h-11 rounded px-4 font-medium`, selected `bg-paper font-semibold text-terracotta`. Each row stays one button containing the words "Table T1" (the browser tests' `openTableBill` finds it that way). The API already lists requested bills first. Table bills become rows separated by `border-t border-line`, not cards: label at `narrow text-2xl`, details in `text-ink-muted`, amount at `narrow text-[19px]`, right-aligned. Pickup numbers use `narrow`.

- [ ] **Step 2: Mark waiting requests by time.** A bill with `bill_requested_at` shows its minutes: 3 or more is amber, 5 or more red, the same limits as the Floor's `paying` state. Add to `lib/bill.ts` with a test:

```ts
/** Same limits as the Floor's "paying" state (services/api/src/services/floor.py): 3 min amber, 5 min red. */
export function requestLevel(requestedAt: string | null, nowMs: number): "none" | "amber" | "red" {
  if (!requestedAt) return "none";
  const minutes = (nowMs - Date.parse(requestedAt)) / 60_000;
  return minutes >= 5 ? "red" : minutes >= 3 ? "amber" : "none";
}
```

```ts
  it("ages a bill request like the Floor does", () => {
    const at = "2026-12-24T16:00:00Z";
    const after = (min: number) => Date.parse(at) + min * 60_000;
    expect(requestLevel(null, after(9))).toBe("none");
    expect(requestLevel(at, after(2))).toBe("none");
    expect(requestLevel(at, after(3))).toBe("amber");
    expect(requestLevel(at, after(5))).toBe("red");
  });
```

The chip keeps its words ("Card machine requested", "Bill requested"), adds the minutes in a separate `<span>`, and is `bg-now text-cream`, `bg-soon text-soon-ink` or `bg-busy text-terracotta`. The page's one-second `now` ticker must also run while any open bill has a request.

- [ ] **Step 3: Run** tests and the money browser tests again. **Step 4: Commit.** `git commit -m "feat(owner): Bills in the new look"`

### Task 13: Kitchen

**Files:** Modify `(kitchen)/kitchen/page.tsx`, `(kitchen)/layout.tsx`, `components/KitchenChoices.tsx`, `lib/kitchen.ts`, `lib/kitchen.test.ts`.

- [ ] **Step 1: Change the words, test first.** In `kitchen.test.ts`: `activeLabel(0)` is `"0 orders"`, `1` is `"1 order"`, `2` is `"2 orders"`, `100` is `"100 orders"`; and add:

```ts
  it("ages a ticket at 10 and 20 minutes", () => {
    expect(ticketAge(9)).toBe("bg-busy text-terracotta");
    expect(ticketAge(10)).toBe("bg-soon text-soon-ink");
    expect(ticketAge(20)).toBe("bg-now text-cream");
  });
```

Run: FAIL. Then in `kitchen.ts`:

```ts
/** Header count on the kitchen screen: "1 order", "3 orders". */
export const activeLabel = (n: number) => `${n} ${n === 1 ? "order" : "orders"}`;

/** The ticket's top band: amber from 10 minutes, red from 20. The minutes are always written on it too. */
export const ticketAge = (minutes: number) =>
  minutes >= 20 ? "bg-now text-cream" : minutes >= 10 ? "bg-soon text-soon-ink" : "bg-busy text-terracotta";
```

- [ ] **Step 2: Replace the ticket**

```tsx
const label = order.pay_forward ? "Shared chai" : (order.pickup_label ?? order.table_label ?? "Takeaway");
const spoken = order.pay_forward ? "Pay-it-forward · Chai" : order.pickup_label ? `Pickup ${order.pickup_label}` : order.table_label ? `Table ${order.table_label}` : "Takeaway";

              <article key={order.id} className="overflow-hidden rounded-lg bg-paper text-ink">
                <header className={`flex items-center justify-between gap-3 px-4 py-3 ${ticketAge(elapsedMinutes)}`}>
                  <h2 aria-label={spoken} className={`narrow leading-none ${order.pay_forward ? "text-4xl" : "text-[56px]"}`}>
                    {label}
                  </h2>
                  <span className="text-[26px] font-semibold">{elapsedMinutes} min</span>
                </header>
                {order.allergens_to_avoid.length > 0 && (
                  <p className="bg-ink px-4 py-3 text-[19px] font-bold leading-snug text-cream">
                    Guest allergies: {order.allergens_to_avoid.join(", ")}
                  </p>
                )}
                <ul className="px-4 py-1">
                  {order.items.map((item) => (
                    <li key={item.id} className="border-t border-line py-3 text-[25px] font-semibold leading-tight first:border-t-0">
                      <div className="grid grid-cols-[44px_1fr]">
                        <span className="narrow">{item.quantity}</span>
                        <span>
                          {keepUnits(item.kitchen_name)}
                          {item.option_label && <span className="block text-xl">{keepUnits(item.option_label)}</span>}
                          <KitchenChoices choices={item.choices} />
                          {item.notes && <span className="mt-1 block text-xl text-danger-fg">Note: {item.notes}</span>}
                        </span>
                      </div>
                      {item.conflict_with_order_allergens && (
                        <p className="mt-2 rounded-[5px] bg-now px-3 py-2 text-[19px] text-cream">
                          Allergy warning: contains {item.matched_allergens.join(", ")}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="p-3 pt-1">
                  <button type="button" aria-label={`Ready, ${label}`} onClick={() => handleBump(order.id)} className="btn-primary min-h-16 w-full text-[22px]">
                    Ready
                  </button>
                </div>
              </article>
```

The spoken headings keep "Table T1", "Pickup K-042" and "Pay-it-forward · Chai", so browser tests that look for those headings still match. Header: `<Logo className="h-7" />`, `<h1>Kitchen</h1>`, the count, the clock at `narrow text-[34px]` in `h:mm` form, the sound button ("Sound is on" / "Turn on sound", `aria-pressed`), and "Bring back T2 (42 s)" for the last ready ticket. Plain words elsewhere: "Loading the kitchen…", "Not updating live. Checking every few seconds." (same `data-testid`), "Nothing to cook. New orders appear here.", errors "Couldn't mark it ready. Try again." and "Too late to bring it back: only within 60 seconds." Grid: `grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3 items-start`. Nothing pulses.

A link back to Today is new and needed: the screen has none today. Put it at the end of the header, "Leave kitchen".

`KitchenChoices` lines become `text-xl font-semibold text-danger-fg`, sentence case as written. The layout's demo strip keeps its words without the emoji or blur.

- [ ] **Step 3: Check allergies by hand.** Order a dish that conflicts with a guest's allergy: the band names the allergy above the dishes, and the dish carries its own warning. Compare with the old screen: nothing that was shown is missing. Read it from two metres on a 1080p screen.

- [ ] **Step 4: Run** tests. **Step 5: Commit.** `git commit -m "feat(owner): kitchen tickets in the new look and plain words"`; say in the body that the count's wording changed by design.

---

## Stage 4: The rest

### Task 14: Sales

**Files:** `git mv` `(dashboard)/brief/` to `(dashboard)/sales/`. Create `components/RunChart.tsx`, `RunChart.test.tsx`. Modify `lib/analytics.ts`, `lib/analytics.test.ts`, `next.config.ts`, `components/ServiceReportCard.tsx`.

- [ ] **Step 1: Write the failing wording tests** in `analytics.test.ts`:

```ts
describe("plain words for suggestions", () => {
  const base = { rank: 1, item_id: "i", option_id: null, item: "Naan", title: "", formula: "", estimated_impact_per_week: 101 };
  it("says what to do, why, and how it was worked out", () => {
    expect(actionWords({ ...base, type: "promote_puzzle", evidence: { weekly_units: 13, unit_margin: 2430, median_units: 200 } }, "PKR", false)).toEqual({
      title: "Put Naan where guests see it first",
      why: expect.stringMatching(/^You keep Rs\s2,430 on each one, but only 13 sell a week\.$/),
      how: "Estimated as if a fifth more sold each week.",
    });
    expect(actionWords({ ...base, type: "reprice_plowhorse", evidence: { weekly_units: 120, price: 60, unit_cost: 9, median_unit_margin: 300 } }, "PKR", false)).toEqual({
      title: expect.stringMatching(/^Raise Naan from Rs\s60 to Rs\s63$/),
      why: "120 sell a week, and you keep little on each one.",
      how: "Estimated with a price 5% higher and slightly fewer sold.",
    });
    expect(actionWords({ ...base, type: "review_dog", evidence: { weekly_units: 4, unit_margin: 20, median_unit_margin: 300 } }, "PKR", false).title).toBe(
      "Rework, reprice or replace Naan",
    );
    const vat = { ...base, type: "reprice_plowhorse" as const, evidence: { weekly_units: 9, price: 10, unit_cost: 2, median_unit_margin: 9 } };
    expect(actionWords(vat, "GBP", true).title).toBe("Raise the price of Naan by 5%");
  });
  it("names menu groups without jargon", () => {
    expect(CLASS_WORDS).toEqual({
      star: "Sells well, earns well", plowhorse: "Sells well, earns little",
      puzzle: "Earns well, sells little", dog: "Sells little, earns little",
    });
  });
  it("lists the best sellers", () => {
    const row = (name: string, weekly_units: number) => ({ name, weekly_units, unit_margin: 1 }) as MenuEngineeringItem;
    expect(bestSellers([row("Raita", 36), row("Naan", 120), row("Roti", 97)], 2).map((r) => r.name)).toEqual(["Naan", "Roti"]);
  });
});
```

- [ ] **Step 2: Run:** FAIL. Then add to `analytics.ts` (and set `CLASS_COLORS` to `star "#1F6B3B"`, `plowhorse "#6A5163"`, `puzzle "#381932"`, `dog "#8D7186"`):

```ts
export const CLASS_WORDS: Record<MenuClass, string> = {
  star: "Sells well, earns well",
  plowhorse: "Sells well, earns little",
  puzzle: "Earns well, sells little",
  dog: "Sells little, earns little",
};

// Mirrors REPRICE_PCT in services/api/src/services/brief.py.
const REPRICE = 1.05;

/** A suggestion in an owner's words. Every number comes from the server's evidence. */
export function actionWords(a: BriefAction, currency: string, pricesIncludeTax: boolean): { title: string; why: string; how: string } {
  const n = (key: string) => Number(a.evidence[key]);
  switch (a.type) {
    case "promote_puzzle":
      return {
        title: `Put ${a.item} where guests see it first`,
        why: `You keep ${money(n("unit_margin"), currency)} on each one, but only ${n("weekly_units")} sell a week.`,
        how: "Estimated as if a fifth more sold each week.",
      };
    case "reprice_plowhorse":
      return {
        // Where menu prices include VAT the evidence is net of it: a price no guest ever sees.
        title: pricesIncludeTax
          ? `Raise the price of ${a.item} by 5%`
          : `Raise ${a.item} from ${money(n("price"), currency)} to ${money(n("price") * REPRICE, currency)}`,
        why: `${n("weekly_units")} sell a week, and you keep little on each one.`,
        how: "Estimated with a price 5% higher and slightly fewer sold.",
      };
    case "review_dog":
      return {
        title: `Rework, reprice or replace ${a.item}`,
        why: `Only ${n("weekly_units")} sell a week, and you keep ${money(n("unit_margin"), currency)} on each one.`,
        how: "Estimated as if those sales went to a typical dish instead.",
      };
    case "prep_target":
      return { title: a.title.replace("Prep targets for", "Get ready for"), why: `Likely to sell most: ${a.item}.`, how: "From the forecast below, rounded up so you do not run out." };
  }
}

export const bestSellers = (items: MenuEngineeringItem[], count = 5) =>
  [...items].sort((a, b) => b.weekly_units - a.weekly_units).slice(0, count);
```

- [ ] **Step 3: Write the chart, test first**

```tsx
// apps/owner-web/src/components/RunChart.test.tsx
import { describe, expect, it } from "vitest";
import { runPoints } from "./RunChart";

describe("runPoints", () => {
  const day = (over: Record<number, number>) => {
    let sum = 0;
    return Array.from({ length: 24 }, (_, h) => String((sum += over[h] ?? 0)));
  };
  it("starts at the first hour with money and ends today at this minute", () => {
    const r = runPoints({ hourly: day({ 13: 200, 20: 300 }).slice(0, 22), usual: day({ 14: 100, 22: 50 }), minute: 20 });
    expect(r.from).toBe(13);
    expect(r.today[0]).toEqual([13, 0]);
    expect(r.today[1]).toEqual([14, 200]); // a total at the end of the hour that starts at 13
    expect(r.today.at(-1)).toEqual([21 + 20 / 60, 500]);
    expect(r.usual.at(-1)).toEqual([r.to, 150]);
    expect(r.max).toBe(500);
  });
  it("has nothing to draw on a day without money", () => {
    expect(runPoints({ hourly: ["0", "0"], usual: null, minute: 5 }).today).toEqual([]);
  });
});
```

```tsx
// apps/owner-web/src/components/RunChart.tsx
"use client";

import React, { useEffect, useRef, useState } from "react";
import { formatPrice } from "ui";
import type { TodaySales } from "../lib/today";

type Point = [hour: number, total: number];

/** Running totals as [hour, money] points, from the first hour with money on either side. */
export function runPoints({ hourly, usual, minute }: { hourly: string[]; usual: string[] | null; minute: number }) {
  const first = (h: string[]) => h.findIndex((v) => Number(v) > 0);
  const starts = [first(hourly), usual ? first(usual) : -1].filter((h) => h >= 0);
  if (!starts.length) return { from: 0, to: 24, max: 0, today: [] as Point[], usual: [] as Point[] };
  const from = Math.min(...starts);
  // The usual line stops once its day has no more to add.
  const usualEnd = usual ? usual.findIndex((v) => Number(v) === Number(usual[23])) + 1 : 0;
  const to = Math.max(hourly.length, usualEnd);
  const line = (h: string[], end: number): Point[] => [
    [from, 0],
    ...h.slice(from, end).map((v, i): Point => [from + i + 1, Number(v)]),
  ];
  const now = hourly.length - 1 + minute / 60;
  // Before the first usual hour there is nothing of today to draw yet.
  const today = now < from ? [] : [...line(hourly, hourly.length - 1), [now, Number(hourly.at(-1))] as Point];
  const past = usual ? line(usual, to) : [];
  return { from, to, max: Math.max(0, ...today.map((p) => p[1]), ...past.map((p) => p[1])), today, usual: past };
}

const H = 270;
const hourText = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;

/** Today's money against a usual day: two lines, named where they end. */
export function RunChart({ sales, currency }: { sales: TodaySales; currency: string }) {
  // Drawn at its real width, so the labels keep their size on a phone.
  const frame = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(1100);
  useEffect(() => {
    if (!frame.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width) - 16)));
    watch.observe(frame.current);
    return () => watch.disconnect();
  }, []);
  const minute = Number(new Intl.DateTimeFormat("en-GB", { minute: "2-digit", timeZone: sales.timezone }).format(new Date(sales.server_time)));
  const { from, to, max, today, usual } = runPoints({ hourly: sales.hourly, usual: sales.usual?.hourly ?? null, minute });
  if (!max) return <p className="text-ink-muted">No bills paid yet today</p>;
  const x = (h: number) => ((h - from) / (to - from || 1)) * W;
  const y = (v: number) => H - (v / max) * (H - 24);
  const path = (points: Point[]) => points.map(([h, v], i) => `${i ? "L" : "M"}${x(h).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const end = today.at(-1) ?? [from, 0];
  const step = Math.max(1, Math.ceil((to - from) / (W < 600 ? 4 : 8)));
  const hours = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  return (
    <div ref={frame}>
    <svg
      viewBox={`-8 -8 ${W + 16} ${H + 40}`}
      role="img"
      aria-label={`${formatPrice(end[1], currency)} so far today${sales.usual ? `; a usual ${sales.weekday} has ${formatPrice(Number(sales.usual.by_now), currency)} by now` : ""}`}
      className="h-auto w-full"
    >
      <line x1={0} x2={W} y1={H} y2={H} className="stroke-line" />
      {usual.length > 0 && <path d={path(usual)} fill="none" className="stroke-field" strokeWidth={2} strokeDasharray="2 6" strokeLinecap="round" />}
      <path d={path(today)} fill="none" className="stroke-terracotta" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(end[0])} cy={y(end[1])} r={7} className="fill-terracotta" />
      <text x={x(end[0]) - 14} y={Math.max(12, y(end[1]) - 12)} textAnchor="end" className="fill-terracotta text-[15px] font-semibold">
        Today
      </text>
      {usual.length > 0 && (
        <text x={W} y={y(usual.at(-1)![1]) + 24} textAnchor="end" className="fill-ink-muted text-[13px] font-medium">
          Usual {sales.weekday}
        </text>
      )}
      {hours.map((h, i) => (
        <text key={h} x={x(h)} y={H + 24} textAnchor={i === 0 ? "start" : h === to ? "end" : "middle"} className="fill-ink-muted text-[13px]">
          {hourText(h)}
        </text>
      ))}
    </svg>
    </div>
  );
}
```

When nothing is paid today but a usual day exists, `today` is a flat line at zero and the usual line still draws.

- [ ] **Step 4: Build the page.** Title "Sales". A two-tab `tablist` ("Today", "Last 28 days") in the same style as Bills, Today first. Data: the existing brief load, plus `/today` on mount and every 60 seconds.

  - **Today tab:** the sales line and comparison exactly as on Today (`money`, `compareText`), `RunChart`, then two columns: "Ways to earn more" and "Sold most, last 28 days"; then `ServiceReportCard`. If only one request fails, the other half still shows.

```tsx
<section>
  <h2 className="mb-2 text-[17px]">Ways to earn more</h2>
  {brief.actions.length === 0 && <p className="text-ink-muted">Suggestions appear once there are sales to learn from.</p>}
  <ul>
    {brief.actions.map((a) => {
      const words = actionWords(a, brief.currency, brief.prices_include_tax);
      return (
        <li key={a.rank} className="grid grid-cols-[1fr_auto] gap-x-6 border-t border-line py-3">
          <div>
            <h3 className="text-base">{words.title}</h3>
            <p className="text-ink-muted">{words.why}</p>
            <details>
              <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">How this was worked out</summary>
              <p className="pb-2 text-sm text-ink-muted">{words.how}</p>
            </details>
          </div>
          {a.estimated_impact_per_week != null && (
            <p className="text-right">
              <span className="narrow text-[22px] text-good">
                {a.estimated_impact_per_week >= 0 ? "+" : ""}
                {money(a.estimated_impact_per_week, brief.currency)}
              </span>
              <span className="block text-[13px] text-ink-muted">{exVat("a week, estimated", brief.prices_include_tax)}</span>
            </p>
          )}
        </li>
      );
    })}
  </ul>
</section>
```

  - **Last 28 days tab:** every other block the page has now, in this order: revenue, average order, what you keep, service charge, extras; the summary with its source mark; the menu chart (corner labels from `CLASS_WORDS`, plus a plain table of the same dishes so the chart is not hover-only); payments and tax; shared chai; the forecast; "Generate demo data" (demo mode only). Headings: "Average order value", "What you keep after ingredients", "How each dish does", "Payments and tax", "What next week may bring".
  - The forecast badge becomes `Tested on past weeks: off by about ${Math.round(wape * 100)}%`, or `Too little history to test (12 days)`. No method names.
  - Subtitle of this tab: "Sales by when they were ordered{, excl. VAT}, {start} to {end}. Today's page counts money when it is paid."
  - The "Simulated data" notice stays on both tabs.

- [ ] **Step 5: Turn the redirect round** in `next.config.ts`: `{ source: "/brief", destination: "/sales", permanent: false }`.

- [ ] **Step 6: Update the moved page test.** The extras tests open the "Last 28 days" tab first; its checks stay the same. Add: a failed `/today` still shows the suggestions; a failed brief still shows the chart.

- [ ] **Step 7: Run** everything, look at PKR, AED and GBP venues at three widths, commit. `git commit -m "feat(owner): Sales replaces the Revenue Brief"`

### Task 15: Menu

**Files:**
- API: `services/api/src/schemas/owner.py:111` (`OwnerSize`), `services/api/tests/test_options.py`
- Owner: create `lib/menu.ts`, `lib/menu.test.ts`; modify `menu/page.tsx`, `menu/page.test.tsx`, `components/ServesEditor.tsx` (type)

- [ ] **Step 1: API, test first.** In `test_options.py`, next to an existing owner menu test, assert that each size in `GET /api/restaurants/{slug}/menu-items` carries its stored `unit_cost` as an owner. Run: FAIL (`KeyError: 'unit_cost'`). Add `unit_cost: Decimal` after `price` in `OwnerSize`. Run: PASS. Confirm no guest response uses `OwnerSize`: `grep -rn "OwnerSize" services/api/src` shows only `schemas/owner.py` and `routers/owner.py`. Regenerate the client (Task 5, Step 7).

- [ ] **Step 2: Rules, test first**

```ts
// apps/owner-web/src/lib/menu.test.ts
import { describe, expect, it } from "vitest";
import { dishNames, dishPrice, matches, type OwnerMenuItem } from "./menu";

const item = (over: Partial<OwnerMenuItem>): OwnerMenuItem =>
  ({ id: "1", category: "Karahi", price: "1100", unit_cost: "500", sizes: [], available: true, allergen_verified: true, dietary_verified: true,
     translations: [{ language: "en", name: "Chicken Karahi" }], ...over }) as OwnerMenuItem;

describe("menu rows", () => {
  it("puts the English name first whatever order the API sends", () => {
    const t = [{ language: "ur", name: "چکن کڑاہی" }, { language: "en", name: "Chicken Karahi" }];
    expect(dishNames(item({ translations: t }))).toEqual({ main: "Chicken Karahi", local: { language: "ur", name: "چکن کڑاہی" } });
    expect(dishNames(item({ translations: [t[0]] }))).toEqual({ main: "چکن کڑاہی", local: null });
    expect(dishNames(item({ translations: [] })).main).toBe("Unnamed dish");
  });
  it("prices a dish with sizes from its cheapest size", () => {
    expect(dishPrice(item({}))).toEqual({ from: false, price: 1100, cost: 500, keep: 600 });
    const sizes = [{ price: "2100", unit_cost: "900" }, { price: "1100", unit_cost: "480" }] as OwnerMenuItem["sizes"];
    expect(dishPrice(item({ sizes }))).toEqual({ from: true, price: 1100, cost: 480, keep: 620 });
  });
  it("finds a dish by either name and filters by status", () => {
    const both = item({ translations: [{ language: "en", name: "Naan" }, { language: "ur", name: "نان" }] });
    expect(matches(both, { text: " naa ", section: "", status: "" })).toBe(true);
    expect(matches(both, { text: "نان", section: "", status: "" })).toBe(true);
    expect(matches(both, { text: "", section: "BBQ", status: "" })).toBe(false);
    expect(matches(item({ available: false }), { text: "", section: "", status: "sold_out" })).toBe(true);
    expect(matches(item({ allergen_verified: false }), { text: "", section: "", status: "unchecked" })).toBe(true);
    expect(matches(item({}), { text: "", section: "", status: "unchecked" })).toBe(false);
  });
});
```

```ts
// apps/owner-web/src/lib/menu.ts  (move the OwnerMenuItem and MenuTranslation interfaces here from the page)
export function dishNames(i: OwnerMenuItem): { main: string; local: MenuTranslation | null } {
  const en = i.translations.find((t) => t.language === "en");
  const other = i.translations.find((t) => t.language !== "en") ?? null;
  return en ? { main: en.name, local: other } : { main: other?.name ?? "Unnamed dish", local: null };
}

export function dishPrice(i: OwnerMenuItem): { from: boolean; price: number; cost: number; keep: number } {
  const cheapest = [...i.sizes].sort((a, b) => Number(a.price) - Number(b.price))[0];
  const { price, unit_cost } = cheapest ?? i;
  return { from: i.sizes.length > 0, price: Number(price), cost: Number(unit_cost), keep: Number(price) - Number(unit_cost) };
}

export interface MenuFilter {
  text: string;
  section: string;
  status: "" | "on_menu" | "sold_out" | "unchecked";
}

export const isChecked = (i: OwnerMenuItem) => i.allergen_verified && i.dietary_verified;

export function matches(i: OwnerMenuItem, f: MenuFilter): boolean {
  const text = f.text.trim().toLowerCase();
  return (
    (!text || i.translations.some((t) => t.name.toLowerCase().includes(text))) &&
    (!f.section || i.category === f.section) &&
    (f.status === "" || (f.status === "on_menu" ? i.available : f.status === "sold_out" ? !i.available : !isChecked(i)))
  );
}
```

Add `unit_cost: string | number` to `OwnerSize` in `ServesEditor.tsx`.

- [ ] **Step 3: Build the page.** The last money column says "Price less cost", not "You keep": UK and Dubai menu prices include VAT, so calling it what the owner keeps would count tax as earnings.

Keep the page's loading code and its three request handlers. Their `alert()` calls become `setError(...)`, shown as `<p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">`. New state and rows (`toggleAvailable` and `verify` stand for the existing PATCH and `/verify` handlers; keep their real names):

```tsx
  const [filter, setFilter] = useState<MenuFilter>({ text: "", section: "", status: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const currency = venue?.currency ?? "PKR";
  const money = (n: number) => formatPrice(n, currency);
  const sections = [...new Set(items.map((i) => i.category))].sort();
  const shown = items.filter((i) => matches(i, filter));
  const unchecked = items.filter((i) => !isChecked(i)).length;
  const dish = items.find((i) => i.id === editing) ?? null;

  const cells = (i: OwnerMenuItem) => {
    const { main, local } = dishNames(i);
    const p = dishPrice(i);
    return {
      name: (
        <>
          <span className="font-semibold">{main}</span>
          {local && <span lang={local.language} dir="auto" className="ms-3 text-ink-muted">{local.name}</span>}
        </>
      ),
      price: `${p.from ? "from " : ""}${money(p.price)}`,
      cost: money(p.cost),
      less: money(p.keep),
      allergens: (
        <>
          {i.allergens.length ? `Contains ${i.allergens.join(", ")}` : "None listed"}
          {!isChecked(i) && <span className="chip chip-unverified ms-2">Not checked</span>}
        </>
      ),
      onMenu: (
        <button type="button" role="switch" aria-checked={i.available} aria-label={`${main} on the menu`} onClick={() => toggleAvailable(i)}
          className="flex min-h-11 items-center gap-2 font-medium">
          <span aria-hidden="true" className={`flex h-6 w-10 rounded-full p-0.5 ${i.available ? "justify-end bg-terracotta" : "bg-field"}`}>
            <span className="size-5 rounded-full bg-cream" />
          </span>
          {i.available ? "Yes" : "Sold out"}
        </button>
      ),
      edit: (
        <button type="button" aria-label={`Edit, ${main}`} onClick={() => setEditing(i.id)} className="btn-quiet">
          Edit
        </button>
      ),
    };
  };
```

```tsx
      <PageHeader
        title="Menu"
        subtitle={`${items.length} dishes${unchecked ? `, ${unchecked} not checked for allergens or diet` : ""}`}
        actions={<Link href="/menu/ingest" className="btn-primary">Add from a photo</Link>}
      />
      <div className="flex flex-wrap gap-2">
        <input type="search" aria-label="Search dishes" placeholder="Search dishes" value={filter.text}
          onChange={(e) => setFilter({ ...filter, text: e.target.value })} className="field sm:max-w-xs" />
        <select aria-label="Section" value={filter.section} onChange={(e) => setFilter({ ...filter, section: e.target.value })} className="field sm:w-auto">
          <option value="">All sections</option>
          {sections.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Status" value={filter.status}
          onChange={(e) => setFilter({ ...filter, status: e.target.value as MenuFilter["status"] })} className="field sm:w-auto">
          <option value="">Every dish</option>
          <option value="on_menu">On the menu</option>
          <option value="sold_out">Sold out</option>
          <option value="unchecked">Not checked</option>
        </select>
      </div>
      {shown.length === 0 && <p>No dishes match. Clear the filters.</p>}
      <table className="hidden w-full text-left lg:table">
        <thead className="text-sm text-ink-muted">
          <tr>
            {["Dish", "Section", "Price", "Cost", "Price less cost", "Allergens", "On the menu"].map((h) => (
              <th key={h} scope="col" className="py-2 pe-4 font-medium">{h}</th>
            ))}
            <th scope="col"><span className="sr-only">Edit</span></th>
          </tr>
        </thead>
        <tbody>
          {shown.map((i) => {
            const c = cells(i);
            return (
              <tr key={i.id} className="border-t border-line">
                <th scope="row" className="py-2 pe-4 text-base font-normal">{c.name}</th>
                <td className="pe-4 text-ink-muted">{i.category}</td>
                <td className="narrow whitespace-nowrap pe-4">{c.price}</td>
                <td className="narrow whitespace-nowrap pe-4">{c.cost}</td>
                <td className="narrow whitespace-nowrap pe-4">{c.less}</td>
                <td className="pe-4">{c.allergens}</td>
                <td className="pe-4">{c.onMenu}</td>
                <td>{c.edit}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul className="lg:hidden">
        {shown.map((i) => {
          const c = cells(i);
          return (
            <li key={i.id} className="border-t border-line py-2">
              <p className="flex justify-between gap-3"><span>{c.name}</span><span className="narrow whitespace-nowrap">{c.price}</span></p>
              <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm text-ink-muted">
                <span>{c.allergens}</span>{c.onMenu}{c.edit}
              </div>
            </li>
          );
        })}
      </ul>
      <Sheet open={dish !== null} onClose={() => setEditing(null)} title={dish ? dishNames(dish).main : ""}>
        {dish && (
          <div key={dish.id} className="space-y-4">
            {/* The page's existing ServesEditor, SpiceEditor and (not for a pay-forward dish) ChoiceEditor, with
                their existing props, then the existing two verify controls, worded "Mark allergens checked" /
                "Allergens checked" and "Mark diet checked" / "Diet checked". */}
          </div>
        )}
      </Sheet>
```

Cost and "price less cost" are left out of the phone rows to keep them to two lines; they are in the sheet, above the editors, as one line: `Cost {c.cost}, price less cost {c.less}`.

- [ ] **Step 4: Update the page test.** It counted "Choices (" on the open page; the editors now open per dish. New form: open "Edit, Latte" and find the choices editor; open "Edit, Chai for a stranger" and find none. Add: GBP shows `£3.00` and never `€`; an Urdu-first dish shows its English name first. Stub the `<dialog>` methods as in Task 9.

- [ ] **Step 5: Run** all, check Angeethi House in the browser (rupees, English first, 27 dishes), commit. `git commit -m "feat(owner): Menu as one table, in the venue's currency and English first"`

### Task 16: Reviews, What-if, Import from photo, Tables & QR

**Files:** `reviews/page.tsx`, `ai/page.tsx`, `menu/ingest/page.tsx`, `tables/page.tsx`, `components/{ChoiceEditor,ServesEditor,SpiceEditor,PayForwardTile,ServiceReportCard}.tsx`.

Look and wording only: no request, state or validation changes.

- [ ] **Step 1: Apply the house style** to each file: `PageHeader` for titles; `field` for inputs and selects; rows with `border-t border-line` in place of nested cards; real sizes (15 px body, 13 px smallest) in place of `text-[10px]`, `text-[11px]` and `text-xs` body text; arrow characters `↑ ↓` in `ChoiceEditor` become two small SVG arrows (its buttons already have names).

- [ ] **Step 2: Reviews.** Stars as words and number, no red for low ratings. "Didn't like" lines stay.

- [ ] **Step 3: What-if words**

| Now | New |
|---|---|
| What-if Calculator | What-if |
| Deterministic weekly estimate… | "See what a change might do to a normal week. Based on the last 28 days of sales." |
| Demand surge | Busier than usual |
| Demand multiplier (1.2) | "How many times busier (1.2 is 20% more)" |
| Elasticity (optional) | inside "More options": "How strongly guests react to price (optional)" |
| Baseline / week, Scenario / week, Change / week | A normal week, With this change, The difference |
| Assumptions | What this assumes |

Placeholders keep the default numbers the server uses. Every result carries "estimated".

- [ ] **Step 4: Import from photo.** Title "Add from a photo"; "Read the menu"; "Reading the photo…"; "Check these before guests see them". Keep the limit as "3 photos an hour in the demo".

- [ ] **Step 5: Tables & QR.** Title "Tables and QR codes", "Print all QR codes" without the emoji. The printed cards themselves must not change: compare the print preview before and after.

- [ ] **Step 6: Sweep.** This must print nothing outside `bills/[id]/print` and the QR print card:

```bash
grep -rnE "font-mono|font-serif|uppercase|tracking-wider|rounded-(xl|2xl|3xl)|shadow|animate-(pulse|ping)|#[0-9A-Fa-f]{6}|VLM|SSE|plowhorse[^_]|[⚠✓✕🔊🔇🚨ℹ🖨]" apps/owner-web/src --include=*.tsx | grep -v test
```

(`CLASS_COLORS` lives in a `.ts` file and is fine.)

- [ ] **Step 7: Run** tests; update only the wording that changed, with reasons; commit page by page: `feat(owner): Reviews in the new look`, and so on.

---

## Stage 5: Proof

### Task 17: Browser tests

**Files:** Modify `e2e/flows.spec.ts`, `e2e/self-service.spec.ts`. Create `e2e/today.spec.ts`.

- [ ] **Step 1: Update changed words only.** Playwright matches names without regard to case, so headings such as `TABLE T1` still match "Table T1".

| File, line | From | To |
|---|---|---|
| `flows` 78, 171; `self-service` 221, 238, 568 | button `BUMP` | button `/^Ready, /` |
| `self-service` 219, 237 | `0 ORDERS ACTIVE`, `1 ORDER ACTIVE` | `getByText("0 orders", { exact: true })`, `getByText("1 order", { exact: true })` |
| `self-service` 101 | `Ordered` | `In the kitchen` |
| `self-service` 106 | `Paying` | `Wants to pay` |
| `flows` 138 | "Real-time kitchen stream for restaurant: …" | `page.getByRole("region", { name: "Tables" })` is visible and the switcher has `KEHWA` |
| `flows` 140–148 | `/brief`, "Revenue Brief", "Crunching order history…", "Ranked actions", "7-day demand forecast" | go to `/brief`, expect the URL to be `/sales`; heading "Sales"; heading "Ways to earn more" (60 s timeout); open tab "Last 28 days"; headings "Payments and tax" and "What next week may bring" |
| `flows` 152–155 | "Demand surge", "Change / week", "Assumptions" | "Busier than usual", "The difference", "What this assumes" |

- [ ] **Step 2: Write the Today story**

```ts
// e2e/today.spec.ts
import { expect, test, type Page } from "@playwright/test";
import { ANGEETHI, OWNER, clearDemoLimits, demoApi, openTable, openTableMenu, placeOrder, resetVenue, venueTables } from "./helpers";

async function ownerPage(page: Page) {
  await page.goto(`${OWNER}/login`);
  await page.getByRole("button", { name: "Enter as demo owner" }).click();
  await expect(page).toHaveURL(`${OWNER}/`);
  await page.getByRole("combobox", { name: "Venue" }).selectOption(ANGEETHI);
}
const paidToday = async (page: Page) => {
  const body = await (await page.request.get(`${OWNER}/api/restaurants/${ANGEETHI}/today`)).json();
  return Number(body.paid_total);
};

test.describe.serial("Today", () => {
  test.beforeAll(async () => {
    clearDemoLimits();
    await resetVenue(ANGEETHI);
  });

  test("an owner settles from Today and the bill becomes a brick", async ({ page, browser }) => {
    await openTable(ANGEETHI, "T1");
    const guest = await (await browser.newContext()).newPage();
    await openTableMenu(guest, (await venueTables(ANGEETHI)).T1.qr_token);
    await guest.getByRole("button", { name: "Add Naan", exact: true }).click();
    await guest.getByRole("button", { name: /View order/ }).click();
    await placeOrder(guest); // not orderOne: that approves the order through the API

    await ownerPage(page);
    const tables = page.getByRole("region", { name: "Tables" });
    await tables.getByRole("button", { name: "Approve, T1" }).click();
    await expect(tables.getByText("In the kitchen").first()).toBeVisible();

    await guest.getByRole("button", { name: "Pay bill" }).click();
    await guest.getByRole("dialog").getByRole("button", { name: /^Cash/ }).click();

    const before = await paidToday(page);
    await tables.getByRole("button", { name: "Settle bill, T1" }).click();
    const sheet = page.getByRole("dialog", { name: /^Table T1 · Bill no\. \d{4}$/ });
    await sheet.getByRole("button", { name: "Confirm received" }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(`${OWNER}/`); // stays on Today

    await expect(tables.getByText("Needs clearing").first()).toBeVisible();
    await expect.poll(() => paidToday(page)).toBe(before + 150);
    await expect(page.getByRole("img", { name: /paid on \d+ bills?\./ })).toBeVisible();
    await tables.getByRole("button", { name: "Mark cleared, T1" }).click();
    await expect(tables.getByRole("button", { name: "Open table, T1" })).toBeVisible();
  });

  test("staff see the room and never the money", async ({ page }) => {
    const res = await page.request.post(`${OWNER}/api/auth/demo-login`, { data: { role: "staff", venue: ANGEETHI } });
    expect(res.ok()).toBeTruthy();
    const asked: string[] = [];
    page.on("request", (r) => asked.push(r.url()));
    await page.goto(`${OWNER}/`);
    await expect(page.getByRole("region", { name: "Tables" })).toBeVisible();
    await expect(page.getByText(/still on the tables|usual/i)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Sales" })).toHaveCount(0);
    expect(asked.filter((u) => u.endsWith("/today") || u.endsWith("/reviews"))).toEqual([]);
    const staff = await demoApi("staff", ANGEETHI);
    expect((await staff.get(`/api/restaurants/${ANGEETHI}/today`)).status()).toBe(403);
    await staff.dispose();
  });

  test("every page is reachable from the phone tabs", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${OWNER}/login`);
    await page.getByRole("button", { name: "Enter as demo owner" }).click();
    for (const name of ["Sales", "Reviews", "What-if", "Menu", "Tables & QR"]) {
      await page.getByRole("button", { name: "More" }).click();
      await page.getByRole("dialog", { name: "More" }).getByRole("link", { name }).click();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
    }
  });
});
```

One Naan is Rs 150 in the demo menu (`data/seed/angeethi_house.json`). The refused-mismatch story already exists in `self-service` 3 and now runs through the shared sheet.

- [ ] **Step 3: Run all** on a fresh stack: `pnpm exec playwright test`. Everything passes. If `self-service` story 5 fails on "K-002", the database is not fresh.

- [ ] **Step 4: Commit.** `git commit -m "test(e2e): Today, and the owner app's new words"` with each changed expectation's reason in the body.

### Task 18: Final looks and docs

- [ ] **Step 1: Guest pages did not change.** Build `main` in a separate worktree and compare full-page screenshots of the guest menu, dish page, order page and landing for all four venues, in each language, before and after. Only the landing logo may differ. Also compare `/bills/{id}/print` and the QR print view.

- [ ] **Step 2: Look at every owner page** at 1440, 768 and 390 px with real demo data, plus these states: no tables, nothing paid today, first day of a venue (no usual), 80 paid bills, a table of each state, a long Urdu dish name, API stopped for a minute. Fix what looks wrong in the picture, whatever the code says.

- [ ] **Step 3: Run both design checkers** (from a scratch folder, so no working files land in the repo) on Today, Floor, Bills, Kitchen, Sales, Menu and sign-in: taste-skill `inspect.mjs <url> --app` with 0 FAIL, and `impeccable detect`. Write down any warning kept, and why.

- [ ] **Step 4: Keyboard and screen reader pass.** Every tile action, the bill sheet, More and the menu editors work from the keyboard, with a visible ring on white, plum, red and amber.

- [ ] **Step 5: Docs,** describing only what now exists: `README.md` (owner section: Today, Sales, kitchen wording, routes; Floor wording table at lines 57 to 66), `docs/analytics.md` (new section "Today": paid-dated, subtotal, usual rule, how it differs from the report; "Ways to earn more" wording), `docs/architecture.md` (new endpoint and shared parts), `PRODUCT.md` (Mise now has its own identity: plum, Archivo, the tile M).

- [ ] **Step 6: Everything once more:** full API tests, all TypeScript tests, both lints, `bash scripts/check_branding.sh`, and `bash scripts/verify_phase1.sh`. Report real numbers.

- [ ] **Step 7: Commit.** `git commit -m "docs: the redesigned owner app"`. Do not push or open a pull request unless the user asks.
