# Waiter extras: Wi-Fi, ready time, sold out — design

Date: 2026-12-19. Follows the voice waiter (2026-12-07) and smart waiter (2026-12-13) specs.

## Goal

Guests ask the venue's waiter three everyday questions and get a straight answer:

1. "What's the Wi-Fi?" — the network and password, only for seated guests.
2. "How long for my food?" — how long their order has been in the kitchen and how long the
   kitchen usually takes.
3. "Do you have the chicken karahi?" — when that dish is sold out today, say so and suggest up to
   two dishes from the same menu section.

Out of scope: reviews (own spec later); sold-out dish choices ("is the large size available?" —
the dish sheet already greys out unavailable choices); per-dish prep times; ordering by voice.

## Approach: code answers, the model is never asked

All three follow the allergy and spice pattern. Keyword detectors in English, Urdu and Arabic
(`services/api/src/services/waiter_text.py`) catch the question before the model; the reply is fixed
dictionary text (`en`, `ur`, `ar`) with values filled in by code. The Wi-Fi password and every
number stay out of the model, so the number-consistency check has nothing to police and the mock
inference server is unchanged. Answers carry `source: "code"`.

Order in `_answer` (`services/guest_chat.py`): allergy → Wi-Fi → ready time → sold out → the existing
group / spice / model flow. Allergy questions keep first place.

## Data

- Migration: `restaurant.wifi_name` and `restaurant.wifi_password`, both nullable `Text`.
- Seed: each of the four venues gets a made-up network and password.
- Owner API: the existing owner-only `PATCH /api/restaurants/{slug}/settings` gains `wifi_name`
  (1–64 chars) and `wifi_password` (1–128 chars); omitted keeps, null or blank clears.
  `GET /settings` returns both. Staff cannot read them (owner route).
- Owner app: two fields, "Wi-Fi name" and "Wi-Fi password", in the Tables page's existing
  settings form (renamed "Payments, counter and Wi-Fi"). English only.

## Wi-Fi

- A guest is **seated** when their table has an open sitting (`closed_at IS NULL`) and their
  session is current (`session_is_current`): a phone from the previous party keeps an unexpired
  session but is not seated. Counters never have a sitting, so counter guests are told to ask staff.
- Seated, name and password set: "Wi-Fi: {name} · password: {password}".
- Seated, name set, no password: "Wi-Fi: {name} — no password needed."
- Not seated: "Please ask a member of staff for the Wi-Fi."
- Seated but the venue has no Wi-Fi name: "This venue hasn't added its Wi-Fi here — please ask
  staff."
- Chat memory stores Wi-Fi turns with `q` and `a` blanked (like allergy turns), so the password
  never enters the history later sent to the model. Memory entries gain a `private` flag; `safety`
  is unchanged.

## Ready time

- **When the kitchen got the order**: the bill's `settled_at` for a paid counter order (a bill with
  a `pickup_no`), else the `order_approved` audit time, else `placed_at`. One query gives it to both
  the guest's own orders and the usual time.
- `kitchen_minutes(db, restaurant_id, now)`: the median of `bumped_at` − that time over this venue's
  bumped orders placed in the last 14 days, rounded to the nearest 5 minutes (minimum 5). Fewer
  than 10 such orders → `None`.
- The guest's own orders (`orders.guest_session_id = session.id`, not voided, placed in the last
  day):
  - any `placed` → "Your order went to the kitchen {n} min ago; it usually takes about {m} min."
    where `n` counts from when the kitchen got the oldest open one (whole minutes, minimum 1). If
    `kitchen_minutes` is `None`: "Your order went to the kitchen {n} min ago." only.
  - else any `awaiting_payment` (counter) → "Your order goes to the kitchen once staff confirm your
    payment."
  - else any `pending_approval` → "Your first order is waiting for staff to approve it."
  - else any `bumped` in this session → "Your order is ready." (counter guests collect it themselves)
  - else → "You haven't ordered yet."
- Numbers are Latin digits in every language.

## Sold out

- A dish counts as sold out when `available` is false (and it is not deleted). `waiter_facts`
  still leaves it out; a separate list of sold-out names (in the guest's language, falling back
  like `waiter_facts`) feeds `_named_dish`.
- When the guest names a sold-out dish and names no available dish: "{Dish} is sold out today."
  plus, when any exist, "From the same section: {a}, {b}." — up to 2 available dishes with the
  same `category`, in menu order, returned as dish cards. No allergy claim is made.
- The longest name over available and sold-out dishes decides which dish is named, so an available
  "Garlic Naan" wins over a sold-out "Naan". A sold-out dish's own name is then taken out before
  looking for an available one, so a sold-out "Garlic Naan" does not count as naming "Naan".
- An allergy question about a sold-out dish still gets the allergy safety answer first.

## Detectors (`waiter_text.py`)

- `is_wifi_question`: wifi / wi-fi / internet / password / وائی فائی / انٹرنیٹ / پاس ورڈ /
  واي فاي / الإنترنت / كلمة المرور.
- `is_ready_question`: how long / ready / when will / wait / کتنی دیر / کب / تیار /
  كم من الوقت / متى / جاهز. Not "my order": "can I add to my order?" is not a wait question.
- Sold out has no detector: naming a sold-out dish is enough.

## Tests

- pytest: both detectors in all three languages (and not firing on menu questions such as "hot
  drinks"); each Wi-Fi branch incl. the seated check and memory blanking; `kitchen_minutes` with
  enough and too little history, rounding; each ready branch; sold out with and without same-section
  alternatives; allergy still wins over sold out; owner Wi-Fi routes (member, non-member 404, clear,
  length limits); migration round trip.
- Vitest: owner Wi-Fi card (load, save, clear).
- e2e (`e2e/`): Angeethi House, seated guest asks for Wi-Fi, ready time after ordering, and a
  sold-out dish.
- README and docs describe the three answers only once they are implemented and tested.
