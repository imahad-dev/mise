# Analytics, Forecast and What-if

Everything on the owner **Today** (`/`), **Sales** (`/sales`) and **What-if** (`/ai`) pages is computed
deterministically from orders and bills. "The brief" below is the answer of `GET .../ai/brief`, the
source of the Sales page's suggestions and of its **Last 28 days** tab. The language model never produces a number: it may only
write a short plain-language summary of facts that were already computed, and that text is
rejected unless every number in it appears in those facts.

Code: `services/api/src/services/` — `today.py`, `analytics.py`, `forecast.py`, `brief.py`, `whatif.py`,
`narrative.py`, `simulator.py`.

## Today

`GET /api/restaurants/{slug}/today` (`today.py`, owner only) feeds the money line and the bar on Today
and the Today tab of Sales.

- **Paid, and dated by payment.** It sums the subtotals of `settled` bills whose `settled_at` falls on
  the restaurant's local day. An open bill is never in it: Today shows open tables apart, as "still
  on the tables".
- **Subtotal.** Menu prices, before any tax added on top and before any service charge, the same money
  a table's running total shows. Where menu prices include VAT the figure includes it, and the page
  says "incl. VAT".
- **A usual day** is the average of the latest 4 days of the same weekday, looking back 8 weeks. A day
  without a paid bill was a closed day and is skipped, not averaged as zero. With fewer than 2 such
  days there is no usual day and nothing is compared. `by_now` is what those days had taken by the
  current local time of day, `full_day` their whole day, `hourly` their 24 running totals.
- **Ahead or behind** is paid today minus `by_now`, so it compares the day so far with the same hours,
  never with a whole day.
- Live and simulated bills both count; `includes_simulated` is true when any simulated bill is in today
  or in the days averaged, and the page then says so.

**Why it differs from the last 28 days.** The report below dates a sale by when it was ordered,
excludes VAT where prices include it, and ends yesterday. Today dates it by when it was paid. Guests
pay about an hour after ordering, so order-dated figures would make every evening look behind.
Both tabs of Sales state their rule.

## Data

- Source of truth is the immutable `order_item` snapshot (`quantity`, `unit_price`, `unit_cost`)
  taken when the order was placed. Later menu price or cost edits do not rewrite history.
- Status filter: only `placed` and `bumped` orders count. `cancelled` orders (including staff
  voids and expired counter orders) and `awaiting_payment` counter orders (not paid yet) are
  excluded, as are `pending_approval` first orders waiting for staff (on no bill).
- Paid filter: an order counts only once its bill is `settled`, so orders on an `open` or
  `cancelled` bill are never revenue; a void before settlement removes the order before it ever
  counts. A settled order is dated by its own placement time (`placed_at`), not by the settle
  time. Simulated orders written without a bill (no tax rate in force, see Bills below) stand for
  paid parties and count. The payment mix reads only `settled` bills, dated by `settled_at`.
  Dates and hours use the restaurant's timezone.
- Source filter: `orders.source IN ('live', 'simulated')` (`_SCOPE` in `analytics.py`).
  Pay-it-forward handouts (`source='pay_forward'`, zero-price tickets with no bill) are free
  chai, never sales, so they are excluded from revenue, orders, AOV, menu engineering, pairings,
  peak hours and the forecast. The chai a guest buys for someone else is an ordinary paid line on
  their bill and counts as revenue once like any other item; the brief reports the
  pay-it-forward ledger separately as `pay_forward {bought, given}` over the last 7 local days
  (today included), not narrated and not revenue.
- **Extras**: the brief's `extras {attach_rate_pct, sales, top}` counts priced dish choices from the order
  line snapshot. Attach rate is lines with a priced choice / all lines in scope; sales exclude VAT like
  revenue (`_NET`); `top` is the five most added by quantity. Zeros when there are no lines. Not
  narrated: the model never sees these figures.
- **Daypart**: daytime before 18:00 local time is `lunch`, the evening after is `dinner`.
- Of the analysed sources, `live` and `simulated`, analytics include both; every response reports the
  count of each (`data_sources`) and the UI shows a "Simulated data" banner when any simulated
  orders are in the window.
- Analysis window for KPIs, menu engineering and what-if: the last **28 days** ending yesterday.
- **Sales exclude VAT.** Where menu prices include VAT (UK and Dubai venues, `tax_pricing =
  'included'` on the bill), every sales figure built from order lines (revenue, margin, average
  order value, menu engineering and peak-hour revenue, in the brief and on the Sales page) divides each
  line by its settled bill's own recorded ratio `subtotal / (subtotal − tax_amount)`, so report
  sales match the VAT recorded on the bills to the penny (`_NET` in `analytics.py`). Bills with tax
  on top (Pakistan) and simulated orders without a bill count as they are, so Pakistan figures
  are unchanged. Labels say "excl. VAT" where this applies.

## KPIs

- Revenue = Σ quantity × unit_price
- Orders = distinct orders; AOV = revenue / orders
- Contribution margin = Σ quantity × (unit_price − unit_cost); margin % = margin / revenue

## Menu engineering

Per item: popularity = units sold in the window; unit margin = contribution / units.
Thresholds are the **medians** across items sold in the window (values equal to the median
count as high):

| | margin ≥ median | margin < median |
|---|---|---|
| **units ≥ median** | star | plowhorse |
| **units < median** | puzzle | dog |

The Sales page writes star as "Sells well, earns well", plowhorse as "Sells well, earns little", puzzle
as "Earns well, sells little" and dog as "Sells little, earns little".

Items with no sales in the window are not classified.

**Portion rows.** A dish with sizes (`menu_item_option`) is analysed per (dish, size): "Chicken
Karahi — ½ kg" and "Chicken Karahi — 1 kg" are separate rows with their own units and margins,
because a half and a full portion sell and earn differently. Each row carries the dish's
`item_id` and, for a size row, its `option_id` (null for a dish without sizes). A size
the owner removed keeps its own row under the name it was sold by, with the id `removed:<name>`; a
removed dish or size stays in the sales figures but never in the brief's actions. The brief's actions
name the row they apply to and carry the same two ids. The forecast stays per dish (its
size rows summed). The What-if page works per dish: a price change applies to every size, and
the current price it shows is the units-weighted average of the size prices (this is stated in
the assumptions).

## Pairings and peak hours

- Pair lift = P(A and B in an order) / (P(A) × P(B)) over orders in the window. Pairs seen
  together in fewer than 5 orders are dropped. Top 5 by lift.
- Peak hours: the 3 local hours with the most orders, as average orders and revenue per day.
- The Sales page does not list either; the written summary may use them.

## Payment mix and tax

Over bills settled in the window (live and simulated, like orders), by payment class: `cash`
and `bank_transfer` are **standard**; `card`, `wallet` (JazzCash / Easypaisa) and `raast` (Raast
QR) are **digital**.

- Bills per class, and each class's share of billed revenue (pre-tax subtotal).
- Tax collected per rate (the rate snapshotted on each bill at settle).
- Digital tax saving = Σ over digital bills of (tax at the standard rate in force on the settle
  date − tax actually charged). Bills whose date has no standard rate on file add nothing.

Rates come from `data/tax_rates.json` through `tax_for` (see [architecture.md](architecture.md)).
The tax on the demo's bills is illustrative; the sample bill is not a tax invoice.

The payment mix and tax card is shown only where the jurisdiction's rate differs by payment
method (Pakistan); it is left out of the brief's facts elsewhere.

## Service charge collected

`service_charge_collected` is the sum of `service_charge_amount` on bills settled in the window,
counted by **settle time** (`settled_at`), while revenue is counted by order placement time. It
is the optional service charge (UK venues), shown as "Service charge collected (for staff)" with
the note that UK law requires staff to receive all of it. It is **not revenue**: it is in no sales
figure and is not narrated. Mise records it; it does not pay anyone.

## Forecast

Target: units per item per daypart per day, for the next **7 days**.

Candidates:

1. **Seasonal naive**: same weekday last week, `y[t−7]`.
2. **Trailing 4-week mean**: mean of `y[t−7], y[t−14], y[t−21], y[t−28]` (weeks available).
3. **Gradient boosting**: scikit-learn `HistGradientBoostingRegressor` (Poisson loss, 200
   iterations, learning rate 0.05, 15 leaves, min 20 samples per leaf, fixed random state),
   pooled over all item × daypart series, with features: day of week, daypart, lag-7, lag-14,
   28-day rolling mean ending at `t−7`, and promotion flag. All features are known at a 7-day
   horizon, so no recursive prediction is needed.

Promotion flags come from `audit_log` events of type `promotion`
(`menu_item_id`, `start_date`, `end_date`); the simulator writes these. Future days are
forecast with the promotion flag **off**.

**Backtest**: rolling origin over the last 14 days of history — two folds, each fitting on data
before the origin and predicting the next 7 days. Metrics across all series and both folds:

- WAPE = Σ|actual − forecast| / Σ actual
- MAE = mean |actual − forecast|

The method with the lowest WAPE is used (ties go to the simpler method). The brief shows the
chosen method's WAPE next to the seasonal-naive WAPE. No other accuracy claim is made.

**Interval**: the 80th percentile of backtest residuals scaled by √max(forecast, 1), applied as
forecast ± q·√max(forecast, 1), floored at 0. It is an empirical band from the backtest, not a
guaranteed coverage.

**Limits**

- Fewer than 14 days of history: no backtest, the trailing mean is used, and the forecast is
  flagged **low confidence**.
- Gradient boosting is only a candidate with at least 42 days of history (14 backtest days +
  lag-14 + 14 days of training rows). Otherwise only the baselines are compared.
- Cold start: when a lag is missing, the mean of the known history is used.
- No weather, holidays, events, reservations, price changes or new items are modeled.
- A forecast is stored in `forecast_run` (`model_name`, `metrics` holds the backtest results
  and forecast points, `params` the history range and order counts). It is reused until the
  history changes.

## Ways to earn more

The brief's `actions`. The Sales page puts each in plain words: "Put ... where guests see it first",
"Raise ... from ... to ...", "Rework, reprice or replace ...", "Get ready for ...".

3 to 5 actions, money actions ranked by estimated weekly impact, then a prep action:

| Action | Picked | Estimated impact per week |
|---|---|---|
| Promote puzzle | top 2 puzzles by unit margin | 0.20 × weekly units × unit margin (assumes featuring lifts units 20%) |
| Reprice plowhorse | top 2 plowhorses by units | what-if price change +5% at elasticity −0.8 on the current menu price and cost (margin delta; same baseline as the What-if page) |
| Review dog | dog with the lowest contribution | weekly units × (median unit margin − unit margin) |
| Prep targets | top 3 dishes by forecast for the next day (all sizes of a dish together) | none; prep = ceil(Σ dayparts upper interval bound) |

Weekly units = units in the window / 4. Each action lists its evidence numbers and formula.

In DEMO_MODE the brief response is cached in Redis for 10 minutes; generating demo data clears
that cache. Recomputing a forecast runs in a worker thread so other requests are not blocked.
Money fields carry no currency in their names; the brief and what-if responses include `currency`
(the venue's ISO code) and the template text uses it.

## Summary text and the numbers guard

The facts (KPIs, actions with evidence, pairings by item name, peak hours, payment mix, forecast
method and backtest WAPE) are sent to the configured model with an instruction to only restate numbers. The
response is accepted only if every number in it equals a number in the facts rounded to the
same number of decimals (thousands separators allowed; "one" to "twenty" are read as digits, and any other number word, such as "hundred" or "doubled", is refused). Otherwise, or if the model is
unavailable (no client, daily cap, 429, error), a template summary built from the same facts is
used. `summary_source` says which one was used.

Only aggregate business data goes to the model. No guest, allergen, dietary or personal data is
included.

## Service report

Code: `services/api/src/services/service_report.py` (pure), `GET …/service-report?day=` (owner
only), shown on the Today tab of Sales. It reads one local day's table sittings (visits staff opened),
those that closed that day, and their orders' timestamps.

- **Tables served**: sittings closed by a settled or cancelled bill. Sittings closed by staff or
  by the 90-minute idle timeout are only counted ("closed without a bill") and kept out of every
  average; simulated sittings are counted apart and kept out of everything else.
- **Average time per table**: opened to closed, over served sittings. **Busiest hour**: the local
  hour in which most served sittings opened.
- **Average wait per step**, over served sittings that have both timestamps: first order (opened
  → earliest order placed), waiter confirming the first order (placed → its approval), kitchen
  (per bumped order, from approval, or placement when it did not wait, to bump) and bill (bill
  requested → settled).
- **Slowest hour**: the hour with the longest average time per table, named only among hours
  with at least 2 served sittings, with its slowest step.
- **Red alerts**: every closed sitting replays the Floor thresholds (`floor.py` `THRESHOLDS`):
  seated with no order, first order waiting for the waiter, order waiting for the kitchen and
  bill waiting to be paid each count once when that clock passes red. Waiter calls are not
  recorded per sitting, so they are not replayed.
- The one-sentence summary is narrated like the brief's (numbers guard above), else a template.
  A past day is cached for 7 days, today for 5 minutes.

## What-if calculator

Baseline: weekly units per item over the analysis window (units / 4) at **current** menu price
and cost. Where menu prices include VAT, the current price is divided by 1 + the rate in force
today, so it excludes VAT like the sales figures. Output: weekly baseline vs scenario revenue and contribution margin, the deltas, and
the assumptions applied.

| Scenario | Inputs | Formula |
|---|---|---|
| `price_change` | item, change % (−90…+100), elasticity (default −0.8) | price′ = p(1+c); units′ = units × max(0, 1 + e·c) |
| `promotion` | item, discount % (1…90), elasticity (default −2.0) | price′ = p(1−d); units′ = units × max(0, 1 + e·(−d)) |
| `demand_surge` ("Busier than usual") | multiplier (0…5] | units′ = units × m for every item |

The what-if tool changes base prices only: extras keep their own prices (the owner What-if page says so).

Not modeled: cannibalization or halo effects on other items, kitchen capacity, staffing cost.
The model may write an explanation under the same numbers guard; otherwise a template is used.

## Simulated demo data

`make simulate` (or `POST /api/restaurants/{slug}/demo/simulate-orders`, owner only, DEMO_MODE
only, or the **Generate demo data** button) replaces the restaurant's simulated orders with a
seeded synthetic history ending yesterday. Live orders are never touched. It is limited to 3
runs per hour per client IP, and concurrent runs for one restaurant are serialized by a row
lock (`FOR NO KEY UPDATE` on the restaurant), so two simultaneous requests end with the data of
one run. Orders go through the
same snapshot code as live orders, are stored as `status='bumped'` (so they never appear on the
kitchen display) and `source='simulated'`, under one synthetic expired guest session with no
allergen or dietary data.

Assumptions (`SimAssumptions`, all parameters). These are the defaults; each venue's seed file
has a `simulation` block that overrides them (see below):

| Assumption | Default |
|---|---|
| Days, seed | 56 days, seed 42 |
| Orders (tables) per lunch, Mon→Sun | 7, 8, 8, 9, 11, 15, 13 (Poisson means) |
| Orders per dinner, Mon→Sun | 10, 11, 12, 14, 22, 26, 16 |
| Service windows (local) | lunch 12:00–15:00, dinner 19:00–23:00, uniform arrival minute |
| Party size 1–6 | 10%, 45%, 15%, 22%, 4%, 4% |
| Dishes per order | max(party size, Poisson(1.4 × party size)) |
| Item popularity | proportional to the item's weight (1 when the venue gives none) |
| Option choice | proportional to the item's option weights (equal when none, or when their count no longer matches the item's options) |
| Promotion | the rank-6 item by weight, days 21–27, demand weight × 1.8 (disable with `--no-promo`) |
| Noise | daily multiplicative factor exp(N(0, 0.12)) on arrival rates |
| Payment method | cash 60%, card 20%, wallet 15%, Raast 5% |
| Bill settled after | uniform 45–75 minutes after the order |

**Venue profiles.** `scripts/seed.py` stores the seed's `simulation` block in
`restaurant.onboarding["simulation"]`, together with `weights` (each item's `sim_weight`, by
item key) and `option_weights` (each item's list, in the order of its options). The simulate
endpoint and `scripts/simulate.py` build the assumptions from that profile, then apply the
request's days, seed and promotion switch. Without `--slug`, `scripts/simulate.py` simulates
every demo venue.

| Profile | Angeethi House | Kehwa & Crumb |
|---|---|---|
| Lunch orders, Mon→Sun | 9, 9, 10, 10, 13, 18, 16 | 12, 12, 13, 14, 16, 22, 20 |
| Dinner orders, Mon→Sun | 14, 15, 15, 17, 26, 30, 22 | 16, 16, 18, 20, 26, 30, 24 |
| Lunch window | 13:00–16:00 | 15:00–18:00 (afternoon) |
| Dinner window | 20:00–23:00 | 20:00–23:00 |
| Party size 1–6 | 5%, 20%, 15%, 30%, 15%, 15% | 35%, 40%, 15%, 10%, 0, 0 |
| Dishes per guest | 1.6 | 1.5 |
| Payment mix | cash 60 / card 20 / wallet 15 / Raast 5 | cash 35 / card 40 / wallet 15 / Raast 10 |

**The payment mix is an assumption.** We found no published breakdown of payment methods for
Pakistani restaurants; the shares only make the demo's cash-versus-digital split visible and
must not be read as market data.

Only the methods the venue's jurisdiction accepts are drawn, with the remaining shares
renormalised: a UK or Dubai venue (cash and card only) with the default mix draws cash 75% and
card 25%. A mix with no weight on any accepted method is refused with an error.

**Bills.** Each simulated order is one party with one bill: `source='simulated'`, no bill
number, no table, `status='settled'`, opened at the order time and settled 45–75 minutes later.
The subtotal is the order total; rate, tax, pricing and total come from `charge_for(jurisdiction,
payment method, local settle date, subtotal)`: subtotal plus tax where tax is on top, the subtotal
itself where prices include VAT. Simulated bills carry no service charge. When no tax rate is in force
(no jurisdiction, or a date before the first configured rate) the order is written without a
bill and still counts as a paid sale. Regenerating deletes simulated bills together with simulated orders.

Random draws: arrival times, party sizes and dishes use `default_rng(seed)`; option, payment
method and settle-time draws use a second generator seeded `[seed, 1]`, so changing the payment
mix or an item's options never shifts the order stream.

Item choice is independent of course or category; quantities are capped at 20 per line.
