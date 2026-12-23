# Owner app redesign: design spec

Date: 2026-12-24. Status: design approved from mock-ups, pending spec review.
Branch: `feat/owner-redesign`, from `main` at `b476576`.

## Goal

Give the whole owner side (every owner and staff page, sign-in, the kitchen screen and the Mise
logo) one design of its own, and open it on a new **Today** page that answers "how is tonight
going, and who needs me?" at a glance.

This replaces the owner half of `2026-10-20-design-system-design.md`. Guest pages keep each
restaurant's own look and must not change, except for the Mise logo on the guest app's neutral
landing page.

## The idea

**Every bill paid is a brick in tonight's sales.** The room is a wall of table tiles. The sales bar
above it is built from the same tables: each paid bill is a dark brick as wide as the bill, and
money still on the tables follows in pale or red bricks. Two markers show where a usual day of
this weekday would be by now and at closing. When a table pays, its tile leaves the wall and lands
in the bar.

The brick bar appears only on Today. Other pages share the colours, type and tiles, not the bar.

## Problems being fixed

- Cream paper, serif headings and terracotta everywhere: a stock look, and not Mise's own.
- Owners land on Live orders, which is usually empty and repeats the kitchen screen.
- The Menu page prints `€` for every venue and shows only the first translation, so Angeethi House
  sees euro prices and Urdu-only dish names.
- Floor shows a wall of identical red "Open table" buttons, so red means nothing.
- Developer wording: "Live SSE Connected", "Backtest WAPE", "plowhorse", formulas in monospace.
- The Revenue Brief is about 4,000 px long with its suggested actions near the bottom.
- The phone menu is a sideways-scrolling strip of ten links.

## Decisions

| Topic | Decision |
|---|---|
| Colour | Plum on white. Red and amber only when a table or ticket needs someone |
| Type | Archivo only; its narrow width for table names and money |
| First page | Today, at `/` |
| Live orders | Removed. The kitchen screen has the same data and the same actions |
| Revenue Brief | Becomes Sales, at `/sales`; `/brief` redirects there |
| Import from photo | Leaves the menu; opened from the Menu page's "Add from a photo" button |
| Settling a bill | The existing bill sheet, opened in place on Today |
| "Last 7 days" on Sales | Left out. It was in the mock-up, but the report's figures and suggestions are computed for 28 days only |

## Foundations

### Colour

Guest and owner apps share `packages/ui/src/theme.css`. The owner app overrides the same token names
in its own `globals.css`, after the import, so guest pages cannot change. Token names stay as they
are (`terracotta` carries plum in the owner app), which avoids renaming classes in the shared package.

| Token | Owner value | Use |
|---|---|---|
| `paper`, `card` | `#FFFFFF` | page and surfaces |
| `paper-2` | `#F5EFF3` | free tables, quiet fills |
| `ink` | `#2A1426` | text, 17.1:1 on white |
| `ink-muted` | `#6A5163` | secondary text, 7.1:1 on white, 6.2:1 on `paper-2` |
| `line` | `#E6DBE3` | row dividers |
| `field` (new) | `#8D7186` | input borders, 4.3:1 on white |
| `terracotta` | `#381932` | plum: side menu, buttons, paid bricks; white on it 15.5:1 |
| `terracotta-strong` | `#5B2F53` | plum hover |
| `busy` (new) | `#E0CBDA` | table in use, unpaid bricks; plum on it 10.1:1 |
| `now` (new) | `#CF2F1B` | needs someone now; white on it 5.2:1 |
| `soon` (new) | `#FFB52E` | needs someone soon; `#2F1C00` on it 9.2:1 |
| `good` (new) | `#1F6B3B` | ahead of usual, estimated gain, 6.5:1 on white |
| `kds-*` | plum-black `#220D1E` ground, white tickets | kitchen screen |

The existing danger, warning and safe chip tokens get matching owner values that keep 4.5:1. Colour
never stands alone: a word or a waiting time always says the same thing.

### Type

`@fontsource-variable/archivo` (SIL Open Font Licence), installed locally, with its width axis. Text
is 15–16 px. Table names and money use the narrow width with tabular figures. No serif, no
monospace. Page titles are 26 px. The largest money figure is 40 px; only table names go larger.

### Shape and motion

Corners are 5–8 px. Surfaces are separated by tone or one line, never by a shadow; only sheets and
menus float. Touch targets are at least 44 px. Focus is a 3 px outline that shows on white and on plum.

State changes take 150–250 ms. The one signature move is the paid tile travelling to the bar in
600 ms. With reduced motion, the tile and the bar simply update.

Icons are drawn SVGs. The character icons in use today (`⚠️`, `✓`, `△`, 🔊) go from owner pages.

### Logo

An M laid from table tiles: two tall sides, two short tiles stepping in, and one lit amber tile in
the middle. It replaces `logo-mark.svg` in the owner app, with a plum-ground version for the browser
icon. The guest app's neutral landing page gets the same file so the two apps match.

## Navigation

A plum side menu, without group headings, grouped by spacing:

1. Today, Floor (with the count of tables needing someone), Bills, Kitchen
2. Sales, Reviews, What-if
3. Menu, Tables & QR

Below 1024 px: a top bar with the logo and venue, and five fixed tabs: Today, Floor, Bills, Kitchen,
More. "More" opens a sheet with the remaining pages, the venue switcher and Sign out.

Staff see only group 1, because the API gives the data of groups 2 and 3 to owners alone
(`venue.role` decides). The API's own checks stay the real protection, and a staff member who opens
such a page directly still gets its plain message.

## Today

### Layout

- **Heading:** the venue's local date, the time and "8 of 12 tables busy".
- **Sales line:** the paid total, how it compares with usual, and what is still on the tables.
- **Brick bar.**
- **Wall:** every table, in the Floor API's own label order. Position never changes with urgency, so
  staff learn where each table is.
- **Side column:** In the kitchen (oldest first, up to five, then "2 more" linking to Kitchen), and
  the three newest reviews.

On a phone the order is: sales, bar without table names, "3 tables need you" (red first, then
longest waiting), the other tables, kitchen, reviews. "Need you" means exactly the tables the Floor
count includes: amber or red. Each has one button: its action from the table below, or a link to
Kitchen when food is late and to Floor when nobody has ordered.

### Tiles

A tile shows the table name, a plain state, the time in that state (when the API gives one), the running total and at most one
action. Its colour comes only from the `level` the Floor API already returns: none, amber or red. The
existing time limits do not change. Real evenings may therefore look redder than the mock-up, where
F2's first order had waited 4 minutes in amber; the existing rule turns that red after 2.

| Floor state | Words on the tile | Action |
|---|---|---|
| `free` | Free | Open (quiet text button) |
| `seated`, `waiting_for_open` | Guests waiting to order | Open |
| `seated`, table open | No order yet | none |
| `ordered` | In the kitchen | none |
| `served` | Eating | none |
| `approval_needed` | First order to approve | Approve |
| `called` | The call's reason, else "Waiter called" | Mark done |
| `paying` | Wants to pay | Settle bill |
| `needs_clearing` | Needs clearing | Mark cleared |

Approve, open, mark done and clear use the Floor's existing requests, including its refusals ("New
guests are already seated") and the one-time table code after opening. Declining an order, closing
a table and the rest stay on Floor; pressing the table name goes there. Every action sends exactly
what the tile showed, as Floor does today.

"Settle bill" opens the existing bill sheet over Today. It still asks for the payment method and
sends the expected total and method, and the server still refuses a mismatch. To do this, the sheet
moves out of the 943-line Bills page into `components/BillSheet.tsx`, used by both pages.

### Brick bar

- One brick per bill settled today, in payment order; then one per table with a running total, in
  wall order, coloured like its tile.
- Counter orders become bricks when paid, labelled with their pickup number.
- An order waiting for approval is on no bill, so it is never in the bar.
- Full width is the larger of the usual closing total, and paid plus still on the tables; plus 10%.
- A name shows only where it fits. The bar has one text description with the same figures, and
  the Bills page is its full list.
- When a refresh shows a bill newly paid while Today is open, a copy of that table's tile travels to
  its brick, and the tile itself becomes "Needs clearing" (the mock-up showed "Free", but the
  existing rule asks staff to clear the table first).
  Bricks already present on first load never animate.

### What counts as today's sales

New endpoint `GET /api/restaurants/{slug}/today`, owners only, `response_model=TodayResponse`:

| Field | Meaning |
|---|---|
| `day`, `weekday`, `server_time`, `timezone` | the venue's local day |
| `paid_total` | sum of today's bricks |
| `bills[]` | `id`, `label`, `amount`, `settled_at` |
| `hourly[]` | running total at the end of each local hour so far |
| `usual` | `{days, by_now, full_day, hourly[]}`, or `null` |
| `includes_simulated` | whether any bill counted is synthetic |
| `prices_include_tax` | whether to say "incl. VAT" |

Rules:

- **Money is counted when it is paid** (`settled_at`), for today and for past days alike. Guests pay
  about an hour after ordering, so comparing tonight's payments with past order times would always
  look behind.
- The amount is the bill's `subtotal`: menu prices, before service charge. This matches the
  running total on the tile, so a Rs 7,180 table becomes a Rs 7,180 brick. UK and Dubai venues say
  "incl. VAT".
- **Usual** is the average of the last four days of the same weekday, within eight weeks, that had
  at least one paid bill. Days without a paid bill are treated as closed and skipped. With fewer
  than two such days `usual` is `null`: no markers, and the line reads "Not enough past Thursdays to
  compare yet".
- `by_now` averages what each of those days had taken by the same local time.
- Comparison words: within 2% is "About the same as a usual Thursday"; otherwise "Rs 7,300 ahead of"
  or "Rs 7,300 behind". Behind is in ordinary ink, not red: red is for tables.
- The day changes at local midnight, as in every other Mise report. A bill paid at 00:20 belongs to
  the new day.
- When `includes_simulated` is true, the existing "Simulated data" notice shows.
- Code computes every figure. No model is involved.

The Sales report dates revenue by when an order was placed and excludes VAT (`docs/analytics.md`).
Its totals can differ slightly from Today's. Each page says what it counts, and `docs/analytics.md`
will explain the difference.

### Refreshing and trouble

Today reloads on the kitchen event stream and every 30 seconds, as Floor does. Each part loads by
itself: if reviews fail, the wall still works, and the failed part shows "Couldn't load reviews. Try
again." When the view is older than 45 seconds, a bar says "Not updating. Last updated 9:18 pm", and
nothing animates until it recovers. While loading, plain tile shapes hold the layout.

Empty states: no tables ("Add your tables", linking to Tables & QR); nothing paid yet ("No bills paid
yet today", with the usual markers still showing).

**Staff** see the wall and the kitchen list. They do not see sales, the bar or reviews, and the page
does not request them. Staff-only accounts still land on Kitchen after signing in.

## Other pages

- **Floor:** the same tiles and colours, with every action it has now. "Open" becomes a quiet button,
  so red is only for tables that need someone. Table codes (now at the top of
  the screen instead of inside the tile), declining, closing, the shared-chai tile
  and the stale warning stay.
- **Bills:** the same sections, counter columns and sheet, restyled. A bill a guest has asked for
  comes first and is marked in amber or red with its waiting time. The printed bill keeps the venue's
  own look and does not change.
- **Kitchen:** white tickets on plum-black, oldest first, table name at 56 px and dishes at 25 px. The
  10 and 20 minute limits stay, shown by the ticket's top band and the minutes. Every allergy
  warning shown today stays: named above the dishes and marked on the dish itself. "BUMP" becomes "Ready", "Recall"
  becomes "Bring back T2", and "3 ORDERS ACTIVE" becomes "3 orders". Sound, offline warnings and the
  60-second bring-back stay.
- **Sales (Today tab):** the day's running total against usual as two lines, from `hourly`; then "Ways
  to earn more" and "Sold most, last 28 days" from the existing report; then the existing service
  report.
- **Sales (Last 28 days tab):** everything else the brief holds now: revenue, average order, margin,
  service charge, extras, the summary and its source mark, the menu chart,
  payments and tax, the forecast, shared chai and "Generate demo data".
- **Reviews:** the same figures and lists. Low ratings are in ink, not red.
- **What-if:** the same calculator and results, with plain labels.
- **Menu:** one table row per dish: English name with the local name beside it, section, price, cost,
  price less cost (UK and Dubai prices include VAT, so it is not called what you keep), allergens, on the menu or sold out. Prices use the venue's currency. For a dish with
  sizes, the row shows "from" the lowest price and that size's cost (the owner menu
  response gains `unit_cost` per size; it is stored already). Search, section and status
  filters work on the loaded list. Opening a row shows the existing serves, spice and choice editors,
  and "Mark checked" for allergens and diet. Below 1024 px each row becomes two lines.
- **Import from photo:** the same steps, in plain words.
- **Tables & QR:** the same settings and QR cards.
- **Sign-in:** the logo large on plum beside the form; above it on a phone. Both demo buttons stay,
  only in demo mode: "Enter as demo owner" and "Open kitchen display (demo staff)".

### Wording

| Now | New |
|---|---|
| Live SSE Connected | nothing when working; "Not updating" when not |
| Visual Menu Ingestion (VLM) | Add from a photo |
| Contribution margin | What you keep after ingredients |
| Ranked actions | Ways to earn more |
| Formula: … | "How this was worked out", closed by default, in plain words |
| Star / plowhorse / puzzle / dog | Sells well, earns well / Sells well, earns little / Earns well, sells little / Sells little, earns little |
| Backtest WAPE 12.3% | Tested on past weeks: off by about 12% |
| Demand surge | Busier than usual |
| Allergens Unverified | Not checked |

An estimate always carries the word "estimated".

## Code shape

- `services/api/src/services/today.py` computes the figures; `schemas/today.py` and a route expose
  them. The TypeScript client is regenerated.
- `apps/owner-web/src/lib/today.ts` holds the pure rules: brick widths, comparison words, which bills
  are newly paid, phone order.
- `components/TableTile.tsx` is shared by Today and Floor, `components/BrickBar.tsx` belongs to Today,
  and `components/BillSheet.tsx` is shared by Today and Bills.
- `AppShell` in `packages/ui` is used only by the owner app and is rebuilt in place.
- One new dependency: the Archivo font. No chart or component library.
- No database migration.

## Testing

- **API:** today's total counts only settled bills; dated by payment; local midnight in Karachi, Dubai
  and London; usual with four, two, one and no past days; closed days skipped; `by_now` cut at the
  same local time; counter bills included, unpaid and cancelled ones not; subtotal excludes service
  charge; staff get 403 and non-members 404.
- **Owner unit tests:** brick order and widths; comparison words ahead, behind, level and unknown;
  only newly paid bills animate; every floor state has words and the right action; staff navigation;
  Menu prices in PKR, AED and GBP, and the English name chosen whatever the translation order.
- **Contrast test** for every owner colour pair above, using the existing `contrast` helper.
- **Browser tests:** an owner lands on Today, settles a table from it, and the total rises by that
  bill; a mismatch is still refused; staff see no sales; `/brief` lands on Sales; the phone tabs reach
  every page. Existing tests that look for replaced wording ("BUMP", "Revenue Brief", "0 ORDERS
  ACTIVE") are updated to the new words with the reason in the commit; none is loosened or removed.
- **By eye:** every owner page at 1440, 768 and 390 px, and guest pages before and after to confirm
  they did not change.
- `scripts/check_branding.sh`, and both design checkers on the finished pages.

## Order of work

1. Colours, type, logo, side menu and phone tabs, sign-in.
2. The Today figures (API), then the Today page with the shared tile and bill sheet.
3. Floor, Bills, Kitchen.
4. Sales, Reviews, What-if, Menu, Tables & QR, Import from photo.
5. Browser tests, by-eye checks and docs (`README.md`, `docs/analytics.md`, `docs/architecture.md`,
   `PRODUCT.md`, which still says Mise's own identity comes later).

The app works after each step, though pages not yet reached show the new colours in their old layout.

## Not included

- Counting stock or marking dishes sold out automatically (rejected).
- A dark theme for owner pages; only the kitchen screen is dark.
- Urdu or Arabic owner pages; the owner app stays English.
- A closing time per venue, so a day that runs past midnight still splits at midnight.
- Any change to tax, allergen, approval or settling rules.
