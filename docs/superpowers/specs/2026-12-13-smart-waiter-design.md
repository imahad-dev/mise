# Smart waiter: spice, group plans, memory and in-chat language

Builds on the voice waiter (`2026-12-07-voice-waiter-design.md`, branch `feat/voice-waiter`).

## Problem

The waiter answers each question alone, in one language per visit, and knows nothing about
heat. Guests ask "is it spicy?", "and for 4 of us?", or switch to Urdu mid-meal, and it fails.

## Goals

1. A spice level per dish, set by the owner, that the waiter and the dish sheet show.
2. Group suggestions: "we are 5" gets dishes whose serving sizes cover the group.
3. Memory for the visit, so "it" and "that one" mean the dish just discussed.
4. A guest can switch between the venue's own languages inside the chat.

Out of scope: venue info (hours, address), ingredient and diet answers, hands-free
listening, ordering by voice, languages beyond `restaurant.languages`.

## Approach: code decides, the model phrases

Code works out every fact (spice of a dish, mild dishes, group plan, which dish "it" is).
The model may phrase those facts; its reply passes the existing number-consistency and
allergen-claim checks. When the model fails, is off, or the reply is refused, the same facts
come out as fixed templates in `waiter_text.py` (en, ur, ar). This is the pattern
`safety_answer` and `code_answer` already use.

## 1. Spice level

- `menu_item.spice_level SMALLINT NULL` with check `0..3`: 0 none, 1 mild, 2 medium, 3 hot.
  NULL means the venue has not said. Alembic migration; no backfill.
- Owner menu editor: a five-way choice (Not set, None, Mild, Medium, Hot). Owner app stays
  English. API create/update schemas accept it; `response_model`s return it.
- Seed: realistic values for the four demo venues.
- Guest dish sheet: a small translated label ("Mild", "ہلکا مصالحہ", "حار قليلاً"...) when set.
- Waiter facts carry the word key (`"spice": "mild"`), never the number.
- NULL is never presented as "not spicy": the waiter says the venue has not said and to ask
  staff.

## 2. Spice questions (code)

- "Is X spicy?" / "is it spicy?": the dish named, else the last dish discussed; answer from
  `spice_level`. Unknown dish or NULL level: fixed "ask staff" line.
- "Something not spicy" / "mild dishes": available dishes with level 0 or 1, signature and
  most-ordered first, at most 3.
- Detection: keyword lists per language in `waiter_text.py` (spicy/hot/mild, تیکھا/مرچ/مصالحہ,
  حار/حراق/خفيف), matched on the normalised message, like `has_allergen_claim`.

## 3. Group suggestions (code)

- Detect a party size 1..20 from digits (Latin, Urdu and Arabic-Indic) or number words one to
  ten in en/ur/ar, next to a people word (people/persons/of us, افراد/لوگ, أشخاص/شخص).
- Planner (pure function, tested): from available dishes with a serving size, pick dishes
  greedily, signature then most-ordered then menu order, using each dish's upper serving
  bound, round-robin with quantities (5 people: 2 + 2 + 1) until the sum covers the party;
  at most 3 dishes; non-mains (drinks, desserts, sides, breads) are skipped by category name;
  if the guest said "not spicy", skip levels 2..3 and unknown. No serving data: fixed "ask
  staff" line. A message that names a dish is about that dish, not a group.
- Reply lists each dish with its serving phrase (`serves_phrase`) and price as in facts.
  Code computes no totals beyond the serving sum it states.

## 4. Memory for the visit

- Redis list `waiter:hist:{guest_session_id}`, TTL 2 hours, last 3 exchanges:
  `{"q", "a", "ids", "safety"}` (a safety exchange keeps only its ids), plus the dish ids last shown.
- When no dish is named, spice and allergy answers use the last discussed dish ("it",
  "that", "وہ", "هذا"); the model resolves pronouns itself from the earlier turns.
- The model receives earlier exchanges as prior user/assistant messages. An exchange whose
  answer was a safety answer (allergy) is stored for dish resolution but never sent to the
  model, so guest allergens never reach it. Session ids and preferences are never sent.
- Language switch keeps the history; Redis down means no memory, never an error.

## 5. In-chat language switch

- A chip beside the mic names the venue's other language(s) from `restaurant.languages`.
- Tap: `PATCH /api/guest/session {language}` (already refuses languages the venue does not
  offer), then navigate to the same page in that locale. Urdu and Arabic remain right to left;
  the mic listens in the new language.
- Venues with one language show no chip.

## 6. Mock and tests

- Mock `waiter_reply` learns spice, mild, group and follow-up replies using the facts and the
  code-computed plan it is sent, so demos behave like a model.
- pytest: planner cases, party-size detection in three scripts, spice answers incl. NULL,
  pronoun resolution, history never sends safety turns, migration, schema round trip.
- Vitest: language chip (shown, hidden for single-language venues, PATCH then navigate),
  dish-sheet spice label, owner spice picker; i18n parity keeps keys in all languages.
- e2e: "best dish?" then "is it spicy?" then "we are 4" at Angeethi House.

## Rules this keeps

- Numbers come from code; the model only phrases them and must pass the number check.
- Allergen status stays deterministic; allergy turns never reach the model.
- A venue offers only its own languages.
- Free-only, mock for every check, no client-supplied prompts.
