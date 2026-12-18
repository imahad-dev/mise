# Voice waiter

Date: 2026-12-07. Status: approved in conversation, awaiting written review.
Spec 4 of the guest experience. Follows 3B (four identities).

## Why

A guest should be able to ask the venue's waiter out loud what to eat and get a spoken answer
they can trust: what's best here, how many people a dish feeds, what is in it. Today the guest
has a typed menu assistant that answers in English only, knows nothing about portion sizes or
what sells, and tells the model every price is in euros.

Success test: at each of the four venues, a guest taps the mic, asks "what's your best dish and
is it enough for three of us?" in the page language, hears a short answer naming real dishes
with their real price and serving size, and adds one from its dish card (or opens its sheet). No number
in the answer is one the server did not supply.

## Decisions

1. **Answer and suggest; the guest adds by tapping.** The waiter talks about dishes and shows a
   dish card per dish it names (name, price, serving size, a "Top pick" tag on signature dishes),
   as in the AI-menu reel the user shared. The card has "See {dish}", which opens the normal dish
   sheet, and "Add", which does exactly what the menu's "+" does for that dish: a one-tap add when
   no size or required choice is needed, otherwise the dish sheet. Sizes, choices, the allergen
   acknowledgement and staff approval stay exactly as they are. The waiter itself never changes
   the cart, and nothing is added by voice.
2. **The venue's languages.** It listens and replies in the page language: English everywhere,
   Urdu at Angeethi House and Kehwa & Crumb, Arabic at Noor & Za'atar. This replaces the phase 1b
   rule that the assistant answers in English only.
3. **Tap the mic per question.** One tap, one question; it stops listening at a pause. No
   open-ended listening.
4. **Browser speech, free.** Listening uses the browser's Web Speech API (`SpeechRecognition`),
   speaking uses `speechSynthesis`. No new server, no paid service. Known limits, stated in the
   README: Chrome sends the audio to Google to recognise it; Firefox cannot listen (typing only);
   Urdu voices are rare on phones (text only where none exists).
5. **Serving sizes are data.** Seeded for all four demo menus and editable by owners. The model
   never estimates a portion.
6. **Out of scope:** ordering by voice; open conversation mode; self-hosted speech
   (Whisper/Piper); storing audio or transcripts; the reel ideas (Wi-Fi password, ready-time
   estimate, reviews, stock), which get their own spec.

## Data

- **Serving size.** New nullable integer columns `serves_min` and `serves_max` on `menu_item`
  and on `menu_item_option` (Alembic migration; both null = unknown; `serves_max >= serves_min`
  enforced by a check constraint). A size's figure overrides its dish's. Shown as "Serves 2" or
  "Serves 3–4".
- **Seed.** Realistic figures for every dish and size in the four seed files (e.g. Chicken
  Karahi half kg serves 2, 1 kg serves 3–4; a drink or dessert serves 1). `scripts/seed.py`
  writes them on create and update.
- **Owner menu screen.** A "Serves" field (min, optional max) per dish and per size, saved
  through the existing owner menu item update route.
- **Best sellers.** Code ranks each venue's dishes by quantity in settled orders over the last
  30 days (simulated demo history counts). The waiter gets the top 3 as "most ordered" and the
  featured dishes as "the kitchen's signature". No sales count reaches the model.

## The waiter's facts

For each question the server builds a facts block from the guest session's venue and language.
Only data from that venue's available dishes:

- dish id, name and description in the session language (falling back to the venue default);
- price, and each size's price, formatted by the venue's currency formatter (e.g. `Rs 2,100`,
  `48.00 AED`, `£14.50`) — this replaces the hard-coded `€` in `guest_chat.py`;
- sizes with their serving size; the dish's serving size when it has no sizes;
- vegetarian, vegan and gluten-free flags (marked unverified when `dietary_verified` is false);
- declared allergens (the dish's, plus what its choices may add);
- flags: `signature` (featured), `most_ordered` (top 3).

Never in the facts or the request: the guest's allergen or dietary profile, the session id, the
table, or any personal data. The system prompt is fixed on the server; the guest's words are
only the user message.

## How the waiter answers

- **One route.** The existing guest chat route (`guest_chat` in `routers/guest.py`) becomes the
  waiter: same session cookie, per-session rate limit and daily request cap. Typed and spoken
  questions take the same path.
- **Model output** (validated JSON): `reply` (at most 3 short sentences, written to be spoken),
  `dish_ids` (at most 3), `topic` (`menu`, `allergy_safety` or `other`). Replaces the current
  `AIChatResult` shape.
- **Server checks, in order:**
  1. `dish_ids` not in this venue's available dishes are dropped.
  2. **Allergy safety:** if the guest's message matches the allergy keyword list (English, Urdu
     and Arabic; deliberately broad: allergy, allergic, safe, nut, gluten, dairy, … and their
     Urdu/Arabic forms) or `topic` is `allergy_safety`, the reply is replaced by fixed dictionary
     text: "I can't confirm a dish is safe for an allergy. {Dish} lists: {allergens}. Please
     check with staff." Dish and allergens come from data; with no dish named, the sentence
     without the list. Marked draft translation in `ur` and `ar`.
  3. **Numbers:** `numbers_grounded(reply, facts)` from `services/narrative.py` must pass. If not,
     the reply is replaced by the code-built answer below.
- **Code-built answer** (used on a failed check, model error, rate limit or cap): for a question
  that mentions best/recommend/popular (keyword list, three languages), the signature and
  most-ordered dishes with price and serving size; otherwise "Your waiter can't answer that right
  now — please ask a member of staff." Both from the dictionary. Ordering never depends on the
  model.
- **Voice of the reply:** it speaks as "your waiter at {venue}" — warm, brief, no "Mise", no other
  venue. Replies in the session language; money and numbers stay in Latin digits.
- **Mock provider:** canned waiter replies (best dish, serves, an allergy question, a reply with
  an invented number) so tests and the demo run without a real model.

## The voice screen

In the existing assistant panel (`apps/guest-web/src/components/chat-panel.tsx`), opened by the
floating "Ask {venue}" button:

- A large mic button in the venue's colours above the typing box. Tap: listens in the page
  language (`en-GB`, `ur-PK`, `ar-AE`), shows the words live, stops at a pause or on a second tap.
  The question becomes the guest's bubble and is sent.
- The reply shows as text and is read aloud with the best available voice for that language. A
  speaker toggle (spoken / silent, kept in `localStorage` per phone, read safely when storage is
  unavailable) and a stop button that cuts speech mid-sentence.
- Under the reply, one dish card per dish id: name, price and serving size (from the server's
  facts, never the model's text), a "Top pick" tag for signature dishes, and two buttons: "See
  {dish}" (the dish sheet) and "Add {dish}" (the menu's "+" behaviour). Without a menu on the page
  (the order page) the card shows no buttons.
- Fallbacks: no `SpeechRecognition` → mic hidden, typing works; microphone refused → "Allow the
  microphone to talk to your waiter, or type your question."; nothing heard or a recognition
  error → "I didn't catch that — tap the mic and try again."; no voice for the language → the
  reply as text with "Voice not available on this phone".
- A line under the mic: "Your phone's speech service turns your voice into text." Audio is never
  sent to or stored by Mise.
- Right-to-left in Urdu and Arabic; fits a 320 px phone; under reduced motion the listening state
  is a still glow, not a pulse.
- New guest strings in `en`, `ur`, `ar`, every key present (tested); Arabic never says فاتورة.

## Tests

- **API (pytest):** serving sizes round-trip per dish and per size, the check constraint refuses
  max < min, owner edits are saved and refused for non-members (404); best sellers count only
  settled orders of the last 30 days at this venue; facts use the venue's currency and never `€`;
  a mock reply with an invented number is replaced by the code-built answer; allergy questions in
  English, Urdu and Arabic get the fixed text with data-sourced allergens; dish ids of another
  venue are dropped; the request sent to the model contains no allergen profile, session id or
  table; rate limit and daily cap still apply; model failure gives the code-built answer.
- **Guest unit (Vitest):** speech language per page language; mic hidden without speech support;
  voice choice falls back to text-only; speaker toggle survives missing storage; dictionary
  completeness for the new keys.
- **Browser (Playwright):** speech stubbed with a fake recogniser and synthesiser — at Tikka Town
  "what's your best dish" gets a mock answer with a dish card whose "See" button opens the right
  dish sheet and whose "Add" button puts it in the cart; the same at Noor & Za'atar in Arabic, right-to-left; without speech support the panel
  types; the one-venue walk still holds with the panel open.
- `make ci` and `make verify-f` pass on a fresh stack.
