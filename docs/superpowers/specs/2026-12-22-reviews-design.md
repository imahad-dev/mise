# Reviews — design

Date: 2026-12-22. Plan: `docs/superpowers/plans/2026-12-22-reviews.md`. The last piece of the
waiter reel, left out of the waiter extras spec (2026-12-19).

## Goal

After paying, a guest can rate the visit and the dishes in a few taps. The owner sees the answers
privately. Every guest is also offered the venue's Google review link, if the owner has set one.

Out of scope: low-rating alerts on the Floor; replying to guests; AI summaries of comments;
ratings on the guest menu; editing or deleting a review; simulated reviews (the page starts empty,
in a demo too); photos.

## Rules

1. Only a guest session with a dish it can rate on a settled bill may review that bill. The session
   must be unexpired; it need not be current, because settling the bill ends the visit.
2. One review per session per bill. It cannot be changed after it is sent.
3. Stars (1–5) are required. Dish thumbs and the comment are optional.
4. A guest rates only the dishes this phone ordered on that bill, across all its orders there.
   Cancelled orders and pay-it-forward lines are left out. A dish ordered twice, or in two sizes,
   is one row.
5. The Google link is shown to every guest who sees the card, before and after they send a review,
   whatever they rated. It never depends on the rating: Google does not allow asking only happy
   guests.
6. Reviews are never sent to a model. Every count and average is computed in code.
7. Only owners can read reviews. Staff get the 403 the other owner-only routes give, and
   non-members get 404.

## Data

One migration (`0026`):

- `review`: `id`, `restaurant_id` (cascade), `bill_id` (cascade), `guest_session_id` (nullable,
  set null), `stars` (check 1–5), `comment` (nullable, check ≤ 500 characters), `created_at`.
  Unique on (`bill_id`, `guest_session_id`). Index on (`restaurant_id`, `created_at`).
- `review_dish`: `review_id` (cascade) and `menu_item_id` (restrict, as `order_item`), together the
  primary key; `name` (the order line's `kitchen_name` snapshot, or its `item_name` when that is empty, so the owner page stays English);
  `liked` (boolean).
- `restaurant.google_review_url`: nullable `Text`.

Relationships are `lazy="raise"`, and every query is explicit.

## Guest API

`GET /api/guest/bill` gains `review`, null unless this order can be reviewed or has been:

- `sent`: true once this session has reviewed the bill.
- `dishes`: `menu_item_id` and `name` in the guest's language (the order line's `item_name`), in
  the order they were first ordered.
- `google_url`: the venue's link, or null.

It is set when the bill is settled, the session has a dish to rate, and, for a counter order, the
order has been collected (counter guests pay before they eat).

`POST /api/guest/bill/review?order_id=…` takes `stars`, `dishes` (a list of `menu_item_id` and
`liked`) and `comment`. `order_id` is required and finds the bill as `GET /bill` does.

| Case | Answer |
|---|---|
| Saved | 201 with the bill, `review.sent` true |
| No session | 401 |
| Not this session's order | 404 |
| Bill not settled, nothing to rate, or a counter order not collected | 409 "This order can't be reviewed yet" |
| Already reviewed, including a parallel request that lost on the unique constraint | 409 "You have already sent a review" |
| Stars outside 1–5, comment over 500 characters, a dish not in `dishes`, or a dish listed twice | 422 |

The comment is trimmed, and a blank one is stored as null. The one-review rule already limits
sending, so there is no separate rate limit.

## Guest screen

A `ReviewCard` on the order page, under the bill or pickup card, shown while `bill.review` is set.

- Heading "How was your visit?", then five star buttons as a radio group with names such as
  "4 out of 5 stars". The keyboard works and stars are at least 44 px.
- Choosing a star reveals the dishes (thumbs up and down per dish; tapping a chosen thumb again
  clears it), the comment box with "Only the restaurant sees this", and Send.
- After sending: "Thank you for your feedback!" in place of the form, announced politely. The page
  shows the same after a reload.
- A failed send keeps what the guest entered and says to try again. "Already sent" shows the thank
  you.
- "Review us on Google" sits at the bottom of the card in every state, opens in a new tab and uses
  `rel="noopener noreferrer"`.
- The 30-second bill refresh never clears a half-filled form.
- Text in `en`, `ur` and `ar`; right-to-left in Urdu and Arabic. Stars fill from the reading side.

The order page already shows the "Paid" state for as long as the guest session lasts (4 hours), so
that is also how long a guest has to review.

## Owner API

- `GET /api/restaurants/{slug}/reviews` (owner only):
  - `summary`: the last 30 days' `count` and `average` (one decimal; null with no reviews).
  - `disliked`: up to five dishes with the most thumbs down in the last 30 days, each with `down`
    and `up` counts; only dishes with at least one down. Ties: fewer ups first, then name.
  - `reviews`: the latest 50 of any age, newest first: `stars`, `comment`, `created_at`,
    `table_label` (a counter order shows its pickup label), and each dish's `name` and `liked`.
- `timezone`: the venue's, so times show in local time.
- The response carries no session id, allergens, preferences or bill total.
- `GET` and `PATCH /settings` gain `google_review_url` (≤ 500 characters; omitted keeps, null or
  blank clears). It must be `https`, with no username, port, backslash or `..`, and one of these,
  since other paths on Google's sites can forward guests elsewhere:

  | Host | Path |
  |---|---|
  | `g.page`, `maps.app.goo.gl` | any, not empty |
  | `search.google.com` | under `/local/` |
  | `www.google.com`, `google.com` | `/maps` or under it |
  | `maps.google.com` | `/`, `/maps` or under it |

  Anything else is a 422.

## Owner app

- "Reviews" under Insights at `/reviews`, in English: the average and count, "Dishes guests didn't
  like", then the list. Comments are shown as plain text, in their own direction (`dir="auto"`).
- Empty state: "No reviews yet. Guests can leave one after they pay."
- A staff login sees "Only owners can see reviews" instead of an error.
- "Google review link" joins the Tables page's settings form, now titled "Payments, counter, Wi-Fi
  and reviews", with a hint on where to find the link.

## Seed

No venue gets a Google link: the demo venues are made up and have no Google listing.

## Tests

- **API, guest:** review after settle; refused before settle and before collection; another
  session's order is 404; second review 409; parallel sends leave one review; a dish from another
  phone 422; dishes merge across two orders and leave out voided and pay-it-forward lines; blank
  comment stored as null.
- **API, owner:** 30-day average and count at the window's edge; `disliked` order and limit; latest
  50; staff refused, non-member 404; one venue never sees another's reviews; no private fields in
  the response.
- **Settings:** each allowed host accepted; `http`, a look-alike host (`google.com.example.com`),
  a username, a port, `google.com/url?…` and `/maps/../url` refused; omit keeps and blank clears.
- **Web (Vitest):** card states, thumb toggling, a refresh keeping a half-filled form, a failed
  send, and the Google link present for a 1-star and a 5-star review alike.
- **Browser (`e2e/reviews.spec.ts`):** order, settle, review in English, and the owner sees it; the
  card in Urdu, right to left.
- API client regenerated; README gets one bullet.

## Known limits

- Urdu and Arabic text needs a native speaker's check.
- A guest who closes the order page has to return to it to review; nothing is sent to them.
- Clearing cookies or using another phone gives a new session, but it cannot review without its own
  order on that bill.
