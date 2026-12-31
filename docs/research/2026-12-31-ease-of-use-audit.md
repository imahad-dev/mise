# Ease of use: what guests and owners struggle with, and how Mise does

Research and test date: 2026-12-31. Goal: Mise must be easy for every guest and every owner. Nothing here is
built yet; this is the list to choose from.

**How it was tested.** A real browser at phone size (375 x 812) and desktop size (1366 x 768) on the local
demo stack: scan, menu, cart, order, approval, kitchen Ready, pay sheet, two phones at one table, a slow
connection, and all ten owner screens. Not tested: a real older guest, a real owner, a busy evening, a screen
reader, a real phone on weak mobile data. Urdu and Arabic pages were not reviewed again.

**How strong the evidence is.** The guest surveys are from the USA, and one is by a company that sells QR
ordering. No survey of guests in Pakistan or Dubai was found. Owner evidence is weaker: forum posts and
company reports.

## What the research says

| # | Problem | Evidence |
|---|---|---|
| 1 | Small text, hard to read and browse | 26% name small text as the worst thing ([Toast, 850 US adults, 2024](https://pos.toasttab.com/blog/on-the-line/qr-code-menu-insights)); 55% say hard to read and browse ([Technomic, 1,000 people, 2022](https://restaurantbusinessonline.com/technology/customers-really-dont-qr-code-menus)) |
| 2 | Many people want paper or a person | 81% prefer a physical menu (Toast); 66% dislike having to take out the phone, 57% call it a chore (Technomic) |
| 3 | Everyone at the table should be able to order; changing or explaining an order is hard | [Nielsen Norman Group, restaurant study in China](https://nngroup.com/articles/unmanned-restaurant-case-study); hard-to-change carts: [Baymard](https://baymard.com/research-articles/food-delivery-takeout-launch) |
| 4 | Allergy information does not reach the guest, and guests do not always ask | Half of 964 UK people with a food allergy or intolerance, or parents of such children, had a reaction or near miss in six months; people tell more when they are asked ([UK Food Standards Agency, 2025](https://science.food.gov.uk/article/142308-allergen-information-for-non-prepacked-foods-consumer-experiences-behaviours-and-attitudes)) |
| 5 | Surprise charges | 60% want extra charges stated clearly on the menu (Toast) |
| 6 | Weak signal, power cuts | Earlier Pakistan notes: [2026-10-22 research](2026-10-22-pakistan-restaurant-research.md) |
| 7 | Owners: menu set-up is confusing, marking a dish sold out takes many steps | [Toast owner forum](https://community.toasttab.com/t5/restaurant-operations/bd-p/grow/page/93), [menu building topics](https://community.toasttab.com/t5/forums/filteredbylabelpage/board-id/grow/label-name/menu%20building/page/12) |
| 8 | Owners: too many features, a crowded first screen | Reviews collected by [G2](https://learn.g2.com/best-restaurant-management-software) |

What is worth it: tablets at the table in a 66-restaurant US chain cut meal time by about 10% and raised sales
per bill by only about 1% ([Tan and Netessine, 2020](https://pubsonline.informs.org/doi/fpi/10.1287/mnsc.2019.3430)).
So sell Mise on saved time, not on bigger bills.

## What real reviews say (added 2026-12-31)

**48 guest reviews that mention a QR or app menu, 22 places:** Manchester 35, UAE 12, Pakistan 1. No reviewer names
are kept. Counted by hand; one review can count in several rows.

| What the guest wrote about | Reviews | Mise today |
|---|---|---|
| It worked: easy, own pace, no waiting | 16 | Keep it this simple |
| Code or page slow, hard or not working | 11 | Fast page, no adverts, no app. No help for a dead phone |
| Wanted a paper menu or a person | 10 | **Not solved:** no printed menu, staff cannot order for a guest |
| Food or drinks late, or one person eats alone | 8 | **Not solved:** see fix 8 |
| Charge or tip seen too late | 6 | **Half solved:** see fix 2 |
| Staff rude, absent or did not explain | 6 | Call waiter button; the rest is the restaurant's own training |
| Sold out or kitchen closed, told after sitting down | 3 | Sold out is one tap; **no "kitchen is busy" switch** |
| Group trouble: one phone passed around, or forced to pay apart | 3 | Solved: every phone, one bill |

Strongest examples, in our words:

- Islamabad cafe: 20 minutes to scan, open the link and get past adverts ([source](https://wanderlog.com/place/details/7787839/kaf-coffee)).
- Dubai restaurant: a guest with poor sight could not read the phone and was told there was no paper menu; one appeared when the group left ([source](https://www.tripadvisor.com/Restaurant_Review-g295424-d11883024-Reviews-Ibn_Albahr_Club_Vista_Mare_The_Palm-Dubai_Emirate_of_Dubai.html)).
- Manchester food hall: service charge first seen on the emailed receipt; five people had to order and pay apart; a dish was sold out after ordering. A guest who was given a paper menu and then ordered online was happy ([source](https://www.tripadvisor.com/Restaurant_Review-g187069-d25307124-Reviews-Hello_Oriental-Manchester_Greater_Manchester_England.html)).
- Manchester bar: four meals came one by one and the drinks never came ([source](https://www.tripadvisor.co.uk/Restaurant_Review-g187069-d24799008-Reviews-Mala_Secret_Garden-Manchester_Greater_Manchester_England.html)).

**Owners** (summaries of review sites, not counted): they praise software that new staff learn quickly
([Petpooja, G2](https://www.g2.com/products/petpooja-poss/reviews)). They complain about slow support and faults after
updates ([Foodics, Trustpilot](https://pl.trustpilot.com/review/foodics.com)), menu set-up and changes that take long
([Petpooja, Software Advice](https://www.softwareadvice.com/retail/petpooja-profile/reviews/)), and slowness at busy hours.

**Limits.** The plan was about 100 reviews; 48 were found. Google Maps hides review search without a sign-in, so its
reviews were not searched. Four restaurant pages were opened; most other reviews were read as short extracts in search
results. Searching for "QR" finds more complaints than normal visits would, so the counts show **which** problems
exist, not how common they are. One Pakistani review is not evidence about Pakistan: ask local guests and owners.

## Already solved in Mise

- No app and no account; the QR opens a real menu page, not a PDF.
- Fast on a slow connection: at 400 kbit/s the scan page showed in 0.6 s and the menu was usable in 3.2 s.
- Every phone at the table can order onto one bill; amounts are easy to change in the cart.
- Tax and service charge are stated in small text at the top of the menu, and one tap on the pay sheet removes the
  service charge. The cart does not repeat them (fix 2).
- Call waiter is always on screen. A lost connection does not send an order twice (existing tests).
- Owner: sold out is one tap; the menu has search; Today shows the one button each table needs.
- Owner screens: no sideways scroll, no serious fault from the automatic accessibility check.

## Fix first (small, big effect)

1. **A guest who goes back to the menu loses the order and the bill.** The menu has no link to the order page,
   so no way to Pay bill except the browser's Back button. *Improve:* a fixed "Your order · Pay" button on the menu.
2. **The cart's "Total" is not what the guest pays.** *(new, from reviews)* It leaves out sales tax where prices exclude
   it, and the optional service charge, which starts switched on at payment. *Improve:* the server works out the
   amounts, and the cart shows food, tax, service (optional) and the full total.
3. **Everyone must tick an allergy box, even with no allergy.** All 102 dishes on sale in the four demo venues
   are "not checked", so every order asks the guest to say "I have spoken with staff", which is usually not true.
   People learn to tick without reading, and then the warning is useless for the guest who needs it.
   *Improve:* ask one clear question at the start, "Any food allergies?" with **No, show the menu** and **Yes**.
   Still one tap for most guests. Only a guest who says Yes gets the tick box; the others see one quiet line.
4. **The allergy choice is hidden and cannot be changed.** *Improve:* one line on the menu, "Avoiding: peanuts · Change".
5. **Unclear words.** When the food is ready the guest reads "Prepared / In Progress". *Improve:* "Your food is
   ready". "Back to Menu" becomes "Order more". Remove "Customize your dining experience before viewing the menu".
6. **Small text and small buttons on the guest side.** About 116 of 254 pieces of text on Tikka Town's menu are
   12 px or smaller; section buttons and allergy buttons are 30 px high; "+" is 40 px. *Improve:* text at least
   14 px, dish text 16 px, buttons at least 44 px.
7. **The "Ask" button covers the "+" of a dish** when the menu opens. *Improve:* a smaller round button that
   never sits on a "+".
8. **One table, several kitchen tickets, nothing links them.** *(new, from reviews)* Each phone's order is its own ticket,
   so one guest can be served long before another. *Improve:* the ticket says "Table 4: 2 orders". Read in the code,
   not tested in a busy kitchen.

## Add next (bigger)

9. **Staff take an order for a guest.** *(stronger after reviews)* Today only a guest's phone can order: no phone, flat
   battery, poor sight or an older guest means no order in Mise.
10. **Print the menu** on paper from the same dishes and prices. *(moved up from last)*
11. **Photo of the menu from the phone.** "Add from a photo" asks for the web address of a photo. An owner has a
    phone, not a web address. *Improve:* Take photo / Choose photo.
12. **Check allergens quickly.** Each dish must be opened alone. *Improve:* one dish after another,
    "Correct" or "Change", until all are done. Never one button that marks all dishes checked.
13. **Language button on the menu page.** Now it is only on the scan page and inside the chat.
14. **"Kitchen is busy" switch.** *(new, only 3 reviews: ask owners first)* One tap, and guests see it before they choose.

## Remove or hide

- Ingredient chips in the dish list: they mostly repeat the description and make the menu 6 to 7 screens long.
  Keep them on the dish page.
- The order code and the seconds in the time on the guest's order page.
- "No chai waiting" on the Floor when there is none.
- "What-if" as its own menu entry: move it inside Sales.
- Payment, Wi-Fi and review settings on top of the QR codes page: give them their own Settings page.
- On a phone, free tables on the Floor are so tall that 12 tables take 3 screens: make free tables small.

## Do not add now

- Guest search: 23 to 28 dishes with section buttons do not need it.
- Guest accounts, loyalty points, app download: guests dislike these steps.
- A free-text note to the kitchen: guests would type allergies there, where no check sees them. Use dish choices.
- Split bill: no solid evidence found yet; ask real owners first.
