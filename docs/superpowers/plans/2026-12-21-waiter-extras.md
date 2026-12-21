# Waiter extras (Wi-Fi, ready time, sold out) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The guest waiter answers "what's the Wi-Fi?", "how long for my food?" and questions about a sold-out dish, from code, in English, Urdu and Arabic.

**Architecture:** Same pattern as allergy and spice: keyword detectors in `waiter_text.py` route the question to code before the model; fixed dictionary sentences carry the values. Pure helpers live in a new `services/waiter_extras.py`; `guest_chat._answer` does the DB reads and calls them. The Wi-Fi network is two new `restaurant` columns edited through the existing owner `PATCH /settings` and the Tables page settings form. The model and the mock inference server are untouched.

**Tech Stack:** FastAPI, async SQLAlchemy 2.0, Alembic, Postgres 16, Redis (waiter memory), pytest in Docker; Next.js owner app with Vitest; Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-19-waiter-extras-design.md` (Task 0 brings it in line with three decisions made while planning).

**Running Python tests:** code is copied into the test image, so rebuild before each run:
`docker compose build api-test && docker compose run --rm api-test pytest tests/<file>.py -q`

---

## File map

| File | Change |
|---|---|
| `docs/superpowers/specs/2026-12-19-waiter-extras-design.md` | Task 0: three corrections |
| `services/api/alembic/versions/0025_wifi.py` | create: two columns |
| `services/api/src/models/restaurant.py` | `wifi_name`, `wifi_password` |
| `services/api/src/schemas/owner.py` | settings request/response fields |
| `services/api/src/routers/owner.py` | `patch_settings`, `_settings_response` |
| `scripts/seed.py`, `data/seed/*.json` (4 venues) | seed Wi-Fi |
| `services/api/src/services/waiter_text.py` | detectors + sentences (en/ur/ar) |
| `services/api/src/services/waiter_extras.py` | create: pure text builders |
| `services/api/src/services/guest_chat.py` | routing, DB reads, private memory |
| `apps/owner-web/src/lib/bill.ts`, `.../tables/page.tsx` | Wi-Fi fields in the settings form |
| `e2e/waiter-extras.spec.ts` | create |
| `README.md` | three answers described |
| Tests | `test_owner_wifi.py`, `test_seed_wifi.py`, `test_waiter_text.py`, `test_waiter_extras.py`, `test_waiter_route.py`, `bill.test.ts` |

---

### Task 0: Correct the spec

**Files:**
- Modify: `docs/superpowers/specs/2026-12-19-waiter-extras-design.md`

Three decisions changed while reading the code: (a) there is already an owner-only `PATCH /api/restaurants/{slug}/settings` edited from the Tables page, so no new route; (b) guest sessions do not reliably carry `sitting_id`, so "seated" means the session's table has an open sitting; (c) an open network has no password.

- [ ] **Step 1: Replace the Data section's owner API and owner app bullets**

Replace the two bullets starting "Owner API in `routers/floor.py`" and "Owner app: a small "Wi-Fi" card" with:

```markdown
- Owner API: the existing owner-only `PATCH /api/restaurants/{slug}/settings` gains `wifi_name`
  (1–64 chars) and `wifi_password` (1–128 chars); omitted keeps, null or blank clears.
  `GET /settings` returns both. Staff cannot read them (owner route).
- Owner app: two fields, "Wi-Fi name" and "Wi-Fi password", in the Tables page's existing
  settings form (renamed "Payments, counter and Wi-Fi"). English only.
```

- [ ] **Step 2: Replace the Wi-Fi section's seated and reply bullets**

Replace "- A guest is **seated** when `session.sitting_id` points to …" through "- Seated but the venue has none: …" with:

```markdown
- A guest is **seated** when their session has a table and that table has an open sitting
  (`closed_at IS NULL`) — tables and counters alike; staff opened it either way.
- Seated, name and password set: "Wi-Fi: {name} · password: {password}".
- Seated, name set, no password: "Wi-Fi: {name} — no password needed."
- Not seated: "Please ask a member of staff for the Wi-Fi."
- Seated but the venue has no Wi-Fi name: "This venue hasn't added its Wi-Fi here — please ask
  staff."
```

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-12-19-waiter-extras-design.md
git commit -m "docs(spec): Wi-Fi via owner settings; seated = table has an open sitting"
```

---

### Task 1: Wi-Fi columns

**Files:**
- Create: `services/api/alembic/versions/0025_wifi.py`
- Modify: `services/api/src/models/restaurant.py` (after `service_charge_rate`, ~line 51)

- [ ] **Step 1: Write the migration**

```python
"""Venue Wi-Fi for the waiter (waiter extras).

Revision ID: 0025_wifi
Revises: 0024_spice_level
Create Date: 2026-12-21 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0025_wifi"
down_revision: str | None = "0024_spice_level"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("restaurant", sa.Column("wifi_name", sa.Text(), nullable=True))
    op.add_column("restaurant", sa.Column("wifi_password", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("restaurant", "wifi_password")
    op.drop_column("restaurant", "wifi_name")
```

- [ ] **Step 2: Add the model columns** in `Restaurant`, right after `service_charge_rate`:

```python
    # Given by the waiter only to guests at an open table; never sent to a model.
    wifi_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    wifi_password: Mapped[str | None] = mapped_column(Text, nullable=True)
```

- [ ] **Step 3: Check migrations apply** (conftest runs `alembic upgrade head`)

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_payment_details.py -q`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add services/api/alembic/versions/0025_wifi.py services/api/src/models/restaurant.py
git commit -m "feat(api): restaurant Wi-Fi name and password columns"
```

---

### Task 2: Owner settings carry Wi-Fi

**Files:**
- Modify: `services/api/src/schemas/owner.py` (`PatchSettingsRequest` ~line 199, `SettingsResponse` ~line 226)
- Modify: `services/api/src/routers/owner.py` (`_settings_response` ~line 452, `patch_settings` ~line 501)
- Test: `services/api/tests/test_owner_wifi.py` (create)

- [ ] **Step 1: Write the failing tests**

```python
"""Owners set the venue Wi-Fi in settings; staff never read it (waiter extras spec)."""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from tests.helpers import as_member
from tests.test_payment_details import _venue


async def test_owner_sets_reads_and_clears_wifi(client: AsyncClient, db_session: AsyncSession):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "owner")
    url = f"/api/restaurants/{r.slug}/settings"
    resp = await client.patch(url, json={"wifi_name": " Cafe-Guest ", "wifi_password": "naan2026"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["wifi_name"] == "Cafe-Guest"
    assert resp.json()["wifi_password"] == "naan2026"
    assert (await client.get(url)).json()["wifi_name"] == "Cafe-Guest"

    # Omitted keeps; blank or null clears.
    resp = await client.patch(url, json={"pickup_prefix": "P"})
    assert resp.json()["wifi_password"] == "naan2026"
    resp = await client.patch(url, json={"wifi_name": None, "wifi_password": "  "})
    assert resp.json()["wifi_name"] is None
    assert resp.json()["wifi_password"] is None


@pytest.mark.parametrize(
    "body", [{"wifi_name": "x" * 65}, {"wifi_password": "p" * 129}, {"wifi_name": 5}]
)
async def test_wifi_too_long_is_refused(client: AsyncClient, db_session: AsyncSession, body):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "owner")
    resp = await client.patch(f"/api/restaurants/{r.slug}/settings", json=body)
    assert resp.status_code == 422


async def test_staff_cannot_read_wifi(client: AsyncClient, db_session: AsyncSession):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "staff")
    resp = await client.get(f"/api/restaurants/{r.slug}/settings")
    assert resp.status_code == 403


async def test_wifi_is_404_for_non_members(client: AsyncClient, db_session: AsyncSession):
    r = await _venue(db_session)
    other = await _venue(db_session)
    await as_member(client, db_session, other.id, "owner")
    resp = await client.patch(f"/api/restaurants/{r.slug}/settings", json={"wifi_name": "x"})
    assert resp.status_code == 404
```

- [ ] **Step 2: Run them to see them fail**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_owner_wifi.py -q`
Expected: FAIL — `KeyError: 'wifi_name'` (extra fields are ignored today).

- [ ] **Step 3: Add the schema fields**

In `PatchSettingsRequest`, after `service_charge_rate`:

```python
    # The waiter gives these to seated guests. Omit to keep; null or blank clears.
    wifi_name: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)] | None
    ) = None
    wifi_password: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
        | None
    ) = None
```

Change the existing validator so blank Wi-Fi values also clear:

```python
    @field_validator("service_extra_label", "wifi_name", "wifi_password", mode="before")
    @classmethod
    def _blank_label_clears(cls, v: Any) -> Any:
        # null or a blank value clears it (omit the field to keep it).
        return None if isinstance(v, str) and not v.strip() else v
```

In `SettingsResponse`, after `tax_rule`:

```python
    wifi_name: str | None
    wifi_password: str | None
```

- [ ] **Step 4: Wire the router**

In `_settings_response`, add to the `SettingsResponse(...)` call:

```python
        wifi_name=r.wifi_name,
        wifi_password=r.wifi_password,
```

In `patch_settings`, right after the `service_extra_label` block:

```python
    if "wifi_name" in payload.model_fields_set:
        restaurant.wifi_name = payload.wifi_name
    if "wifi_password" in payload.model_fields_set:
        restaurant.wifi_password = payload.wifi_password
```

Add to the docstring: `` `wifi_name` / `wifi_password`: null or "" clears. ``

- [ ] **Step 5: Run the tests**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_owner_wifi.py tests/test_payment_details.py -q`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add services/api/src/schemas/owner.py services/api/src/routers/owner.py services/api/tests/test_owner_wifi.py
git commit -m "feat(api): owners set the venue Wi-Fi in settings"
```

---

### Task 3: Seed Wi-Fi for the four venues

**Files:**
- Modify: `data/seed/angeethi_house.json`, `data/seed/tikka_town.json`, `data/seed/noor_and_zaatar.json`, `data/seed/kehwa_and_crumb.json` (`restaurant` object)
- Modify: `scripts/seed.py` (`Restaurant(...)` ~line 201; update branch ~line 249)
- Test: `services/api/tests/test_seed_wifi.py` (create)

- [ ] **Step 1: Write the failing test**

```python
"""Each demo venue is seeded with a made-up Wi-Fi network (waiter extras spec)."""

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select

from src.models.restaurant import Restaurant

VENUES = [
    ("data/seed/angeethi_house.json", "angeethi-house"),
    ("data/seed/tikka_town.json", "tikka-town"),
    ("data/seed/noor_and_zaatar.json", "noor-and-zaatar"),
    ("data/seed/kehwa_and_crumb.json", "kehwa-and-crumb"),
]


@pytest.mark.parametrize("path,slug", VENUES)
async def test_venue_has_wifi(db_session, path, slug):
    await seed_data(load_seed_data(path), db_session, rotate_qr=False)
    r = (await db_session.execute(select(Restaurant).where(Restaurant.slug == slug))).scalar_one()
    assert r.wifi_name and r.wifi_password


async def test_reseed_without_wifi_keeps_the_owners(db_session):
    data = load_seed_data(VENUES[0][0])
    await seed_data(data, db_session, rotate_qr=False)
    r = (
        await db_session.execute(select(Restaurant).where(Restaurant.slug == "angeethi-house"))
    ).scalar_one()
    r.wifi_name = "Owner-Set"
    del data["restaurant"]["wifi"]
    await seed_data(data, db_session, rotate_qr=False)
    assert r.wifi_name == "Owner-Set"
```

- [ ] **Step 2: Run it to see it fail**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_seed_wifi.py -q`
Expected: FAIL — `assert None` (and `KeyError: 'wifi'` in the second test).

- [ ] **Step 3: Add `wifi` to each seed's `restaurant` object** (after `"active": true`)

| File | Value |
|---|---|
| `angeethi_house.json` | `"wifi": {"name": "Angeethi-Guest", "password": "garam-naan-26"}` |
| `tikka_town.json` | `"wifi": {"name": "TikkaTown-Guests", "password": "tikka-guest-7"}` |
| `noor_and_zaatar.json` | `"wifi": {"name": "Noor-Guest", "password": "zaatar-2026"}` |
| `kehwa_and_crumb.json` | `"wifi": {"name": "Kehwa-Guest", "password": "crumb-and-chai"}` |

- [ ] **Step 4: Read it in `scripts/seed.py`**

In the `Restaurant(...)` constructor add:

```python
            wifi_name=(rest_data.get("wifi") or {}).get("name"),
            wifi_password=(rest_data.get("wifi") or {}).get("password"),
```

In the update branch, after the `payment_details` block:

```python
        if "wifi" in rest_data:  # as payment_details: a seed without it keeps the owner's
            restaurant.wifi_name = (rest_data["wifi"] or {}).get("name")
            restaurant.wifi_password = (rest_data["wifi"] or {}).get("password")
```

- [ ] **Step 5: Run the seed tests**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_seed_wifi.py tests/test_seed.py -q`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add data/seed/*.json scripts/seed.py services/api/tests/test_seed_wifi.py
git commit -m "feat(seed): made-up Wi-Fi for the four venues"
```

---

### Task 4: Detectors and sentences

**Files:**
- Modify: `services/api/src/services/waiter_text.py` (`TEXT` dicts; new functions after `is_best_question`, ~line 322)
- Test: `services/api/tests/test_waiter_text.py` (append)

- [ ] **Step 1: Write the failing tests** (append; add `is_ready_question`, `is_wifi_question`, `say` to the file's existing `from src.services.waiter_text import (...)` list)

```python
@pytest.mark.parametrize(
    "text",
    [
        "what's the wifi?",
        "Wi-Fi password please",
        "is there internet",
        "وائی فائی کا پاس ورڈ",
        "ما هي كلمة المرور للواي فاي",
        "واي فاي؟",
    ],
)
def test_wifi_question(text):
    assert is_wifi_question(text)


@pytest.mark.parametrize("text", ["what's your best dish", "is the karahi spicy", "کراہی"])
def test_not_wifi(text):
    assert not is_wifi_question(text)


@pytest.mark.parametrize(
    "text",
    [
        "how long for my food?",
        "is it ready yet",
        "when will it come",
        "how long is the wait",
        "کھانا کب آئے گا",
        "کتنی دیر لگے گی",
        "متى يكون جاهز",
        "كم من الوقت",
    ],
)
def test_ready_question(text):
    assert is_ready_question(text)


@pytest.mark.parametrize(
    "text",
    ["can I add to my order?", "call the waiter", "سیخ کباب کیسا ہے", "کباب", "best dish", "hot drinks"],
)
def test_not_ready(text):
    assert not is_ready_question(text)


@pytest.mark.parametrize("lang", ["en", "ur", "ar"])
def test_extras_sentences_exist(lang):
    assert "Net" in say(lang, "wifi", name="Net", password="pw")
    assert "Net" in say(lang, "wifi_open", name="Net")
    say(lang, "wifi_ask_staff")
    say(lang, "wifi_none")
    assert "6" in say(lang, "ready_cooking", n="6", m="15")
    assert "15" in say(lang, "ready_cooking", n="6", m="15")
    assert "6" in say(lang, "ready_cooking_plain", n="6")
    say(lang, "ready_waiting")
    say(lang, "ready_done")
    say(lang, "ready_none")
    assert "Karahi" in say(lang, "sold_out", dish="Karahi")
    assert "Handi" in say(lang, "sold_out_alts", dishes="Handi")
```

- [ ] **Step 2: Run them to see them fail**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_text.py -q`
Expected: FAIL — `ImportError: cannot import name 'is_ready_question'`.

- [ ] **Step 3: Add the sentences** — add these keys to each language dict in `TEXT`. Numbers are filled in as Latin digits by code.

`"en"`:

```python
        "wifi": "Wi-Fi: {name} · password: {password}",
        "wifi_open": "Wi-Fi: {name} — no password needed.",
        "wifi_ask_staff": "Please ask a member of staff for the Wi-Fi.",
        "wifi_none": "This venue hasn't added its Wi-Fi here — please ask staff.",
        "ready_cooking": "Your order went to the kitchen {n} minutes ago; it usually takes "
        "about {m}.",
        "ready_cooking_plain": "Your order went to the kitchen {n} minutes ago.",
        "ready_waiting": "Your first order is waiting for staff to approve it.",
        "ready_done": "Your order is ready — it's on its way.",
        "ready_none": "You haven't ordered yet.",
        "sold_out": "{dish} is sold out today.",
        "sold_out_alts": "From the same section: {dishes}.",
```

`"ur"`:

```python
        "wifi": "وائی فائی: {name} · پاس ورڈ: {password}",
        "wifi_open": "وائی فائی: {name} — پاس ورڈ کی ضرورت نہیں۔",
        "wifi_ask_staff": "وائی فائی کے لیے براہِ کرم عملے کے کسی رکن سے پوچھیں۔",
        "wifi_none": "اس جگہ نے یہاں اپنا وائی فائی شامل نہیں کیا — براہِ کرم عملے سے پوچھیں۔",
        "ready_cooking": "آپ کا آرڈر {n} منٹ پہلے کچن میں گیا؛ عام طور پر تقریباً {m} منٹ لگتے ہیں۔",
        "ready_cooking_plain": "آپ کا آرڈر {n} منٹ پہلے کچن میں گیا۔",
        "ready_waiting": "آپ کا پہلا آرڈر عملے کی منظوری کا انتظار کر رہا ہے۔",
        "ready_done": "آپ کا آرڈر تیار ہے — آ رہا ہے۔",
        "ready_none": "آپ نے ابھی آرڈر نہیں کیا۔",
        "sold_out": "{dish} آج ختم ہو گیا ہے۔",
        "sold_out_alts": "اسی حصے سے: {dishes}۔",
```

`"ar"`:

```python
        "wifi": "الواي فاي: {name} · كلمة المرور: {password}",
        "wifi_open": "الواي فاي: {name} — لا حاجة لكلمة مرور.",
        "wifi_ask_staff": "يُرجى سؤال أحد الموظفين عن الواي فاي.",
        "wifi_none": "لم يُضف هذا المكان الواي فاي هنا — يُرجى سؤال الموظفين.",
        "ready_cooking": "وصل طلبك إلى المطبخ قبل {n} دقيقة؛ يستغرق عادةً حوالي {m} دقيقة.",
        "ready_cooking_plain": "وصل طلبك إلى المطبخ قبل {n} دقيقة.",
        "ready_waiting": "طلبك الأول بانتظار موافقة الموظفين.",
        "ready_done": "طلبك جاهز — إنه في الطريق.",
        "ready_none": "لم تطلب بعد.",
        "sold_out": "{dish} نفد اليوم.",
        "sold_out_alts": "من القسم نفسه: {dishes}.",
```

- [ ] **Step 4: Add the detectors** after `is_best_question`:

```python
_WIFI_EN = re.compile(r"\b(wi-?fi|internet|password)\b", re.IGNORECASE)
_WIFI_WORDS = (
    "وائی فائی",
    "انٹرنیٹ",
    "پاس ورڈ",
    "واي فاي",
    "الإنترنت",
    "كلمة المرور",
)


def is_wifi_question(text: str) -> bool:
    return bool(_WIFI_EN.search(text)) or any(w in text for w in _WIFI_WORDS)


# "wait" as a whole word, so "waiter" never matches; "my order" alone is no wait question.
_READY_EN = re.compile(r"\b(how long|ready|when will|wait)\b", re.IGNORECASE)
_READY_PHRASES = ("کتنی دیر", "كم من الوقت")
# Short words match whole words only: "کب" sits inside "کباب" (kebab).
_READY_TOKENS = {"کب", "تیار", "متى", "جاهز", "جاهزا"}


def is_ready_question(text: str) -> bool:
    if _READY_EN.search(text) or any(p in text for p in _READY_PHRASES):
        return True
    return bool(_READY_TOKENS & set(re.findall(r"\w+", text)))
```

- [ ] **Step 5: Run the tests**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_text.py -q`
Expected: all pass. If an Arabic or Urdu case fails because of an attached prefix or suffix, add that word form to `_READY_TOKENS`; do not switch the short words to substring matching.

- [ ] **Step 6: Commit**

```bash
git add services/api/src/services/waiter_text.py services/api/tests/test_waiter_text.py
git commit -m "feat(waiter): Wi-Fi and ready-time detectors and sentences in three languages"
```

---

### Task 5: Pure text builders

**Files:**
- Create: `services/api/src/services/waiter_extras.py`
- Test: `services/api/tests/test_waiter_extras.py` (create)

- [ ] **Step 1: Write the failing tests**

```python
"""Wi-Fi, ready-time and sold-out answers are built by code (waiter extras spec)."""

from datetime import UTC, datetime, timedelta

from src.services.waiter_extras import kitchen_median, ready_text, sold_out_answer, wifi_text

NOW = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)


def test_wifi_only_for_seated_guests():
    assert wifi_text("en", seated=True, name="Net", password="pw") == "Wi-Fi: Net · password: pw"
    assert wifi_text("en", seated=True, name="Net", password=None) == (
        "Wi-Fi: Net — no password needed."
    )
    assert wifi_text("en", seated=False, name="Net", password="pw") == (
        "Please ask a member of staff for the Wi-Fi."
    )
    assert "hasn't added" in wifi_text("en", seated=True, name=None, password="pw")


def test_kitchen_median_rounds_to_five_and_needs_ten_orders():
    assert kitchen_median([600] * 9) is None
    assert kitchen_median([600] * 10) == 10
    assert kitchen_median([60] * 10) == 5  # never under 5
    assert kitchen_median([780] * 6 + [3000] * 5) == 15  # median 13 min -> 15


def test_ready_cooking_counts_from_the_oldest_open_order():
    orders = [("placed", NOW - timedelta(minutes=6)), ("placed", NOW - timedelta(minutes=2))]
    assert ready_text("en", orders, 15, NOW) == (
        "Your order went to the kitchen 6 minutes ago; it usually takes about 15."
    )
    assert ready_text("en", orders, None, NOW) == "Your order went to the kitchen 6 minutes ago."
    just_now = [("placed", NOW - timedelta(seconds=10))]
    assert ready_text("en", just_now, None, NOW).startswith("Your order went to the kitchen 1 ")


def test_ready_other_states():
    assert ready_text("en", [("pending_approval", NOW)], 15, NOW) == (
        "Your first order is waiting for staff to approve it."
    )
    assert ready_text("en", [("bumped", NOW)], 15, NOW) == "Your order is ready — it's on its way."
    assert ready_text("en", [], 15, NOW) == "You haven't ordered yet."
    assert ready_text("en", [("awaiting_payment", NOW)], 15, NOW) == "You haven't ordered yet."


def test_ready_numbers_stay_latin_in_urdu():
    text = ready_text("ur", [("placed", NOW - timedelta(minutes=6))], 15, NOW)
    assert "6" in text and "15" in text


def _f(i, name, category):
    return {"id": i, "name": name, "category": category}


def test_sold_out_suggests_two_from_the_same_section():
    facts = [
        _f("1", "Mutton Karahi", "Karahi"),
        _f("2", "Naan", "Tandoor"),
        _f("3", "White Karahi", "Karahi"),
        _f("4", "Green Karahi", "Karahi"),
    ]
    reply, ids = sold_out_answer("en", _f("9", "Chicken Karahi", "Karahi"), facts)
    assert reply == (
        "Chicken Karahi is sold out today. From the same section: Mutton Karahi, White Karahi."
    )
    assert ids == ["1", "3"]


def test_sold_out_without_alternatives():
    reply, ids = sold_out_answer("en", _f("9", "Kheer", "Desserts"), [_f("2", "Naan", "Tandoor")])
    assert reply == "Kheer is sold out today."
    assert ids == []
```

- [ ] **Step 2: Run them to see them fail**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_extras.py -q`
Expected: FAIL — `ModuleNotFoundError: No module named 'src.services.waiter_extras'`.

- [ ] **Step 3: Write the module**

```python
"""Wi-Fi, ready-time and sold-out answers: values filled in by code, never by the model."""

from __future__ import annotations

import statistics
from datetime import datetime

from src.services.waiter_text import say, separator

MIN_ORDERS = 10  # below this, the venue's history is too thin to quote a usual time


def wifi_text(language: str, *, seated: bool, name: str | None, password: str | None) -> str:
    if not seated:
        return say(language, "wifi_ask_staff")
    if not name:
        return say(language, "wifi_none")
    if not password:
        return say(language, "wifi_open", name=name)
    return say(language, "wifi", name=name, password=password)


def kitchen_median(seconds: list[float]) -> int | None:
    """Placed-to-done times in seconds -> the usual minutes, to the nearest 5 (at least 5)."""
    if len(seconds) < MIN_ORDERS:
        return None
    minutes = statistics.median(seconds) / 60
    return max(5, int(5 * round(minutes / 5)))


def ready_text(
    language: str, orders: list[tuple[str, datetime]], usual: int | None, now: datetime
) -> str:
    """`orders`: (status, placed_at) of the guest's own orders that are not voided."""
    cooking = [at for status, at in orders if status == "placed"]
    if cooking:
        n = str(max(1, int((now - min(cooking)).total_seconds() // 60)))
        if usual is None:
            return say(language, "ready_cooking_plain", n=n)
        return say(language, "ready_cooking", n=n, m=str(usual))
    statuses = {status for status, _ in orders}
    if "pending_approval" in statuses:
        return say(language, "ready_waiting")
    if "bumped" in statuses:
        return say(language, "ready_done")
    return say(language, "ready_none")


def sold_out_answer(language: str, dish: dict, facts: list[dict]) -> tuple[str, list[str]]:
    """`dish` is sold out; up to 2 available dishes of its category, in menu order."""
    alts = [f for f in facts if f["category"] == dish["category"]][:2]
    reply = say(language, "sold_out", dish=dish["name"])
    if alts:
        names = separator(language).join(f["name"] for f in alts)
        reply += " " + say(language, "sold_out_alts", dishes=names)
    return reply, [f["id"] for f in alts]
```

- [ ] **Step 4: Run the tests**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_extras.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add services/api/src/services/waiter_extras.py services/api/tests/test_waiter_extras.py
git commit -m "feat(waiter): code-built Wi-Fi, ready-time and sold-out answers"
```

---

### Task 6: Route the questions in the waiter

**Files:**
- Modify: `services/api/src/services/guest_chat.py` (imports; `WaiterAnswer` ~line 158; `handle_guest_chat` ~line 333; `_answer` ~line 357; history filter ~line 440)
- Test: `services/api/tests/test_waiter_route.py` (append)

- [ ] **Step 1: Write the failing tests** (append; they reuse the file's `_guest`, `_ask`, `model`, `FakeModel`, the autouse `quiet` store and `ANGEETHI`). Add to the file's imports: `from src.models.order import Order` and `from src.models.sitting import TableSitting` (`MenuItem`, `MenuTranslation`, `uuid`, `datetime`, `UTC`, `timedelta` and `select` are already imported).

```python
async def _seat(db_session, table):
    db_session.add(TableSitting(table_id=table.id))
    await db_session.flush()


def _order(r, s, status, placed, bumped=None):
    return Order(
        guest_session_id=s.id,
        restaurant_id=r.id,
        status=status,
        total=0,
        idempotency_key=uuid.uuid4().hex,
        payload_hash="x",
        placed_at=placed,
        bumped_at=bumped,
    )


NO_MODEL = AssertionError("model must not be called")


async def test_wifi_for_a_seated_guest_never_reaches_the_model(client, db_session, model, quiet):
    r, s, table = await _guest(client, db_session, *ANGEETHI)
    await _seat(db_session, table)
    fake = model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "what's the wifi password?")
    assert out["reply"] == f"Wi-Fi: {r.wifi_name} · password: {r.wifi_password}"
    assert out["source"] == "code"
    assert fake.calls == []
    # The password is not kept where a later model call could read it.
    kept = quiet[str(s.id)][-1]
    assert kept["private"] is True and kept["q"] == "" and kept["a"] == ""


async def test_wifi_refused_when_the_table_is_not_open(client, db_session, model):
    await _guest(client, db_session, *ANGEETHI)
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "wifi?")
    assert out["reply"] == "Please ask a member of staff for the Wi-Fi."


async def test_private_turns_are_not_sent_to_the_model(client, db_session, model):
    r, s, table = await _guest(client, db_session, *ANGEETHI)
    await _seat(db_session, table)
    fake = model(FakeModel({"reply": "Hello!", "dish_ids": [], "topic": "other"}))
    await _ask(client, "wifi?")
    await _ask(client, "hello")
    sent = " ".join(m["content"] for m in fake.calls[-1][1:])
    assert r.wifi_password not in sent


async def test_ready_time_from_kitchen_history(client, db_session, model):
    r, s, _ = await _guest(client, db_session, *ANGEETHI)
    now = datetime.now(UTC)
    for i in range(10):  # history: 15 minutes placed-to-done
        old = now - timedelta(days=1, minutes=i)
        db_session.add(_order(r, s, "bumped", old, old + timedelta(minutes=15)))
    db_session.add(_order(r, s, "placed", now - timedelta(minutes=6, seconds=5)))
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "how long for my food?")
    assert out["reply"] == (
        "Your order went to the kitchen 6 minutes ago; it usually takes about 15."
    )


async def test_ready_waiting_for_approval(client, db_session, model):
    r, s, _ = await _guest(client, db_session, *ANGEETHI)
    db_session.add(_order(r, s, "pending_approval", datetime.now(UTC)))
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "is it ready?")
    assert out["reply"] == "Your first order is waiting for staff to approve it."


async def _sell_out(db_session, r, name):
    item = (
        await db_session.execute(
            select(MenuItem)
            .join(MenuTranslation, MenuTranslation.menu_item_id == MenuItem.id)
            .where(
                MenuItem.restaurant_id == r.id,
                MenuTranslation.language == "en",
                MenuTranslation.name == name,
            )
        )
    ).scalar_one()
    item.available = False
    await db_session.flush()


async def test_sold_out_dish_names_two_from_its_section(client, db_session, model):
    r, *_ = await _guest(client, db_session, *ANGEETHI)
    await _sell_out(db_session, r, "Chicken Karahi")
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "do you have chicken karahi?")
    assert out["reply"] == (
        "Chicken Karahi is sold out today. From the same section: Mutton Karahi, "
        "Chicken White Karahi."
    )
    assert [d["name"] for d in out["dishes"]] == ["Mutton Karahi", "Chicken White Karahi"]


async def test_allergy_question_about_a_sold_out_dish_stays_safe(client, db_session, model):
    r, *_ = await _guest(client, db_session, *ANGEETHI)
    await _sell_out(db_session, r, "Chicken Karahi")
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "is chicken karahi nut free?")
    assert out["reply"].startswith("I can't confirm a dish is safe for an allergy.")
```

- [ ] **Step 2: Run them to see them fail**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_route.py -q`
Expected: the new tests FAIL (model called, or a different reply); the existing tests pass.

- [ ] **Step 3: Imports in `guest_chat.py`**

Change `from sqlalchemy import select, text` to `from sqlalchemy import func, select, text`. Add `is_ready_question` and `is_wifi_question` to the `waiter_text` import list. Add:

```python
from src.models.order import Order
from src.models.sitting import TableSitting
from src.services.waiter_extras import kitchen_median, ready_text, sold_out_answer, wifi_text
```

- [ ] **Step 4: Mark private answers**

```python
@dataclass
class WaiterAnswer:
    reply: str
    dishes: list[dict]  # [{"id", "name", "price", "serves", "signature"}]
    source: str  # "model" | "code"
    safety: bool = False
    private: bool = False  # holds the Wi-Fi password: kept without words, never sent on
```

In `handle_guest_chat`, replace the comment and `remember(...)` call with:

```python
    # Allergy and Wi-Fi exchanges keep only their dish ids: their words stay out of memory.
    blank = result.safety or result.private
    await remember(
        str(session.id),
        {
            "q": "" if blank else message,
            "a": "" if blank else result.reply,
            "ids": [d["id"] for d in result.dishes],
            "safety": result.safety,
            "private": result.private,
        },
    )
```

In `_answer`'s model call, change the history filter line `if not h["safety"]` to:

```python
                    if not h["safety"] and not h.get("private")  # older entries lack the key
```

- [ ] **Step 5: Add the DB helpers** (module level, after `most_ordered_ids`)

```python
KITCHEN_WINDOW = timedelta(days=14)


async def is_seated(db: AsyncSession, session: GuestSession) -> bool:
    """The guest's table (or counter) has a sitting staff opened and have not closed."""
    if session.table_id is None:
        return False
    # shortcut: an idle sitting not yet lazily closed still counts; get_open_sitting would
    # close it, and the waiter must not change table state.
    found = await db.scalar(
        select(TableSitting.id)
        .where(TableSitting.table_id == session.table_id, TableSitting.closed_at.is_(None))
        .limit(1)
    )
    return found is not None


async def kitchen_minutes(db: AsyncSession, restaurant_id: uuid.UUID, now: datetime) -> int | None:
    rows = await db.scalars(
        select(func.extract("epoch", Order.bumped_at - Order.placed_at)).where(
            Order.restaurant_id == restaurant_id,
            Order.status == "bumped",
            Order.placed_at >= now - KITCHEN_WINDOW,
        )
    )
    return kitchen_median([float(s) for s in rows if s is not None and s >= 0])


async def own_orders(db: AsyncSession, session: GuestSession) -> list[tuple[str, datetime]]:
    rows = await db.execute(
        select(Order.status, Order.placed_at).where(
            Order.guest_session_id == session.id, Order.voided_at.is_(None)
        )
    )
    return [(status, placed) for status, placed in rows]
```

(`uuid`, `AsyncSession` and `GuestSession` are imported under `TYPE_CHECKING`; that is enough with `from __future__ import annotations`.)

- [ ] **Step 6: Keep sold-out dish names** — add this helper beside `_named_dish` (same name fallback as `waiter_facts`):

```python
def _name(item: MenuItem, language: str, default_language: str) -> str:
    by_lang = {t.language: t.name for t in item.translations}
    return by_lang.get(language) or by_lang.get(default_language) or next(iter(by_lang.values()), "?")
```

and in `_answer`, right after `cards = {f["id"]: _card(f) for f in facts}`:

```python
    # Sold-out dishes stay out of the facts; only their names are kept, for "do you have…".
    sold_out = [
        {
            "id": str(i.id),
            "name": _name(i, language, restaurant.default_language),
            "category": i.category,
        }
        for i in items
        if not i.available
    ]
```

- [ ] **Step 7: Route the three questions** — in `_answer`, directly after the allergy block (`if is_allergy_question(message): return answer(...)`) and before `if party is not None and not plan:`:

```python
    if is_wifi_question(message):
        reply = wifi_text(
            language,
            seated=await is_seated(db, session),
            name=restaurant.wifi_name,
            password=restaurant.wifi_password,
        )
        return WaiterAnswer(reply, [], "code", private=True)
    if is_ready_question(message):
        now = datetime.now(UTC)
        usual = await kitchen_minutes(db, restaurant.id, now)
        return answer(ready_text(language, await own_orders(db, session), usual, now), [], "code")
    gone = _named_dish(message, sold_out)
    if gone is not None and _named_dish(message, facts) is None:
        return answer(*sold_out_answer(language, gone, facts), "code")
```

- [ ] **Step 8: Run the waiter tests**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_route.py tests/test_waiter_memory.py tests/test_waiter_facts.py tests/test_ai_privacy.py -q`
Expected: all pass. If `test_sold_out_dish_names_two_from_its_section` lists a different second dish, check the Karahi order in `data/seed/angeethi_house.json` and correct the test's expectation to menu order — not the code.

- [ ] **Step 9: Lint**

Run: `uv run --project services/api ruff check services/ scripts/ && uv run --project services/api ruff format --check services/ scripts/`
Expected: no errors (run `uv run --project services/api ruff format services/ scripts/` if only formatting differs).

- [ ] **Step 10: Commit**

```bash
git add services/api/src/services/guest_chat.py services/api/tests/test_waiter_route.py
git commit -m "feat(waiter): answer Wi-Fi, ready-time and sold-out questions from code"
```

---

### Task 7: Owner settings form

**Files:**
- Modify: `apps/owner-web/src/lib/bill.ts` (`settingsBody`, ~line 276)
- Modify: `apps/owner-web/src/app/(dashboard)/tables/page.tsx` (`VenueSettingsBody` ~line 22, `apply` ~line 53, `known` ~line 144, heading ~line 151, form grid ~line 160)
- Test: `apps/owner-web/src/lib/bill.test.ts` (~line 196)

- [ ] **Step 1: Update the test** — in `it("always sends every settings field; empty clears", …)` replace the first `expect(...)` with:

```ts
    expect(settingsBody({ jazzcash: " 03001234567 ", account_title: "Kehwa", pickup_prefix: "", service_extra_label: "  ", wifi_name: " Kehwa-Guest ", wifi_password: "" }, false)).toEqual({
      payment_details: { raast_id: null, jazzcash: "03001234567", easypaisa: null, iban: null, account_title: "Kehwa", sample: false },
      pickup_prefix: null,
      service_extra_label: null,
      sitting_code_required: false,
      wifi_name: "Kehwa-Guest",
      wifi_password: null,
    });
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm --filter owner-web exec vitest run src/lib/bill.test.ts`
Expected: FAIL — the object lacks `wifi_name` and `wifi_password`.

- [ ] **Step 3: Send the fields** — in `settingsBody`'s returned object, after `sitting_code_required`:

```ts
    wifi_name: value("wifi_name"),
    wifi_password: value("wifi_password"),
```

- [ ] **Step 4: Show the fields on the Tables page**

In `VenueSettingsBody` add:

```ts
  /** Given by the waiter to guests at an open table. */
  wifi_name: string | null;
  wifi_password: string | null;
```

In `apply`'s `setForm({...})` add:

```ts
      wifi_name: body.wifi_name ?? "",
      wifi_password: body.wifi_password ?? "",
```

In `known`, add `"wifi_name", "wifi_password"` after `"service_extra_label"`.

Change the card heading text `Payments and counter` to `Payments, counter and Wi-Fi`.

After the grid that holds `pickup_prefix` and `service_extra_label`, add:

```tsx
        <div className="grid gap-3 sm:grid-cols-2">
          {field("wifi_name", "Wi-Fi name", "The waiter gives it to guests at an open table. Empty removes it.", { maxLength: 64 })}
          {field("wifi_password", "Wi-Fi password", "Empty for an open network.", { maxLength: 128 })}
        </div>
```

- [ ] **Step 5: Run the owner tests and lint**

Run: `pnpm --filter owner-web test && pnpm --filter owner-web lint`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add apps/owner-web/src/lib/bill.ts apps/owner-web/src/lib/bill.test.ts "apps/owner-web/src/app/(dashboard)/tables/page.tsx"
git commit -m "feat(owner): Wi-Fi name and password in venue settings"
```

---

### Task 8: Browser test, README, API client

**Files:**
- Create: `e2e/waiter-extras.spec.ts`
- Modify: `README.md` (after the **Memory.** bullet, ~line 28)
- Modify: `packages/api-client/openapi.json`, `packages/api-client/src/generated/schema.d.ts` (regenerated)

- [ ] **Step 1: Write the e2e test**

```ts
import { expect, test } from "@playwright/test";
import { ANGEETHI, clearDemoLimits, openTable, openTableMenu, orderOne, sql, venueTables } from "./helpers";

// Code answers these three; the mock model is never asked.
test.beforeEach(() => clearDemoLimits());

const KARAHI = `(SELECT t.menu_item_id FROM menu_translation t JOIN menu_item m ON m.id = t.menu_item_id
  JOIN restaurant r ON r.id = m.restaurant_id WHERE r.slug = '${ANGEETHI}' AND t.language = 'en'
  AND t.name = 'Chicken Karahi')`;

test.afterEach(() => {
  sql(`UPDATE menu_item SET available = true WHERE id = ${KARAHI}`);
});

test("Angeethi House: Wi-Fi at an open table, a sold-out dish, ready time", async ({ page }) => {
  const table = Object.values(await venueTables(ANGEETHI)).find((t) => t.kind !== "counter")!;
  await openTable(ANGEETHI, table.label);
  await openTableMenu(page, table.qr_token, "en");

  const ask = async (text: string) => {
    await page.getByPlaceholder(/Ask about dishes/).fill(text);
    await page.getByRole("button", { name: /^Send$/ }).click();
  };
  await page.getByRole("button", { name: "Ask Angeethi House" }).click();
  await ask("what's the wifi?");
  await expect(page.getByText("Wi-Fi: Angeethi-Guest · password: garam-naan-26")).toBeVisible();

  sql(`UPDATE menu_item SET available = false WHERE id = ${KARAHI}`);
  await ask("do you have chicken karahi?");
  await expect(page.getByText(/^Chicken Karahi is sold out today\. From the same section:/)).toBeVisible();

  await page.keyboard.press("Escape");
  await orderOne(page, "Naan");
  await openTableMenu(page, table.qr_token, "en");
  await page.getByRole("button", { name: "Ask Angeethi House" }).click();
  await ask("how long for my food?");
  await expect(page.getByText("Your first order is waiting for staff to approve it.")).toBeVisible();
});
```

- [ ] **Step 2: Run it against a mock stack**

Run, one after the other (the stack must use the mock model; never a real provider):

```bash
LLM_PROVIDER=mock DEMO_MODE=true make up
make seed
pnpm exec playwright test e2e/waiter-extras.spec.ts
```

Expected: PASS. If Escape does not close the chat panel, or reopening the menu needs a different helper, copy the navigation from `e2e/smart-waiter.spec.ts` / `e2e/flows.spec.ts` — do not change app code to suit the test.

- [ ] **Step 3: Describe it in the README** — after the **Memory.** bullet:

```markdown
  - **Wi-Fi, ready time and sold out.** These answers come from code; the model is not asked. "What's the Wi-Fi?" gives the venue's network and password only to a guest whose table or counter staff have opened ("Please ask a member of staff for the Wi-Fi." otherwise); owners set it in the Tables page settings, and the password is never kept in the waiter's memory or sent to a model. "How long for my food?" says how many minutes ago the guest's order went to the kitchen and, from the venue's last 14 days (at least 10 finished orders), about how long it usually takes; a first order still waiting for staff says so. Asking for a dish the venue marked unavailable gets "{Dish} is sold out today." and up to two dishes from the same menu section.
```

- [ ] **Step 4: Regenerate the API client** (stack still up)

Run: `make gen-client`
Expected: `openapi.json` and `schema.d.ts` gain `wifi_name` and `wifi_password`.

- [ ] **Step 5: Commit**

```bash
git add e2e/waiter-extras.spec.ts README.md packages/api-client/openapi.json packages/api-client/src/generated/schema.d.ts
git commit -m "test(e2e): Wi-Fi, ready time and sold out; README"
```

---

### Task 9: Full check

- [ ] **Step 1: Run CI locally**

Run: `make ci`
Expected: lint, Python tests in Docker, TypeScript tests and the branding check all pass.

- [ ] **Step 2: Push; open a PR only when the user asks**

```bash
git push -u origin feat/waiter-extras
```
