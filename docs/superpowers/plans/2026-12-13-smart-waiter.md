# Smart Waiter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The voice waiter knows each dish's spice level, plans dishes for a group, remembers the last 3 exchanges of a visit, and lets the guest switch between the venue's languages inside the chat.

**Architecture:** Code decides every fact (spice of a dish, mild dishes, group plan with quantities, which dish "it" is); the model only phrases it and its reply still passes the number and allergen-claim checks, with fixed en/ur/ar templates as the fallback. Memory lives in Redis per guest session; allergy turns are kept without their text and never reach the model. The guest app adds a language chip in the chat that PATCHes the session language and reloads the page in that locale, keeping the conversation via sessionStorage.

**Tech Stack:** FastAPI, async SQLAlchemy 2.0, Alembic, Postgres 16, Redis 7 (`services/api`); the mock model server (`services/inference/mock`); Next.js 15 + Vitest (`apps/guest-web`, `apps/owner-web`); Playwright (`e2e/`).

**Spec:** `docs/superpowers/specs/2026-12-13-smart-waiter-design.md`.

**Branch:** `feat/smart-waiter` (already created from `feat/voice-waiter`). Never commit to main.

## Commands (Windows, Git Bash; `make` is not installed)

- API tests: `docker compose build -q api-test && LLM_PROVIDER=mock docker compose run --rm api-test pytest -q <path>`
- Ruff (as CI runs it): `uv run --project services/api ruff check services/ scripts/` and `uv run --project services/api ruff format --check services/ scripts/`
- Mock tests: `uv run --project services/inference/mock --extra dev pytest services/inference/mock/tests -q`
- Guest/owner tests: `cd apps/guest-web && npx vitest run <path>` (same in `apps/owner-web`); types `npx tsc --noEmit`; lint `npx eslint src --quiet`
- Branding: `bash scripts/check_branding.sh`
- e2e (stack running, see Task 11): `GUEST_URL=http://localhost:3000 OWNER_URL=http://localhost:3001 API_URL=http://localhost:8000 npx playwright test e2e/smart-waiter.spec.ts`

## File map

| File | Change |
|---|---|
| `services/api/alembic/versions/0024_spice_level.py` | create: `menu_item.spice_level` |
| `services/api/src/models/menu.py` | `spice_level` column + check |
| `services/api/src/schemas/owner.py`, `schemas/guest.py` | expose / accept `spice_level` |
| `services/api/src/routers/owner.py` | return and patch `spice_level` |
| `scripts/seed.py`, `data/seed/*.json` | seed spice levels |
| `services/api/src/services/waiter_text.py` | spice/group templates, `is_spice_question`, `wants_mild`, `party_size`, `spice_word` |
| `services/api/src/services/waiter_plan.py` | create: `dish_serves`, `plan_for_group` (pure) |
| `services/api/src/services/waiter_memory.py` | create: Redis history |
| `services/api/src/services/guest_chat.py` | facts gain `spice`; spice/group/memory flow |
| `services/inference/mock/src/canned.py` | spice, follow-up and group replies |
| `apps/guest-web/src/i18n/{types,en,ur,ar}.ts` | `dish.spice`, `ui.waiterSwitchLanguage` |
| `apps/guest-web/src/components/DishSheet.tsx` | spice label |
| `apps/guest-web/src/components/chat-panel.tsx` | language chip, chat kept across the switch |
| `apps/guest-web/src/lib/switch-language.ts` | create: path helper |
| `apps/owner-web/src/components/SpiceEditor.tsx` | create |
| `apps/owner-web/src/app/(dashboard)/menu/page.tsx` | mount SpiceEditor |
| `e2e/smart-waiter.spec.ts` | create |
| `README.md` | describe what shipped |

---

### Task 1: `spice_level` column, schemas and owner PATCH

**Files:**
- Create: `services/api/alembic/versions/0024_spice_level.py`
- Modify: `services/api/src/models/menu.py` (MenuItem `__table_args__`; columns near `serves_max`, ~line 126)
- Modify: `services/api/src/schemas/owner.py` (`OwnerMenuItemResponse` ~line 149, `PatchMenuItemRequest` ~line 160)
- Modify: `services/api/src/schemas/guest.py` (guest menu item ~line 127)
- Modify: `services/api/src/routers/owner.py` (response builder ~line 97, patch ~line 277)
- Test: `services/api/tests/test_owner_spice.py`

- [ ] **Step 1: Write the failing test**

```python
"""Owners set a dish's spice level; guests and the waiter read it (smart waiter spec)."""

import pytest

from tests.test_owner_serves import _url, venue  # noqa: F401  (reuses the venue fixture)


async def test_owner_sets_and_clears_spice(client, venue):  # noqa: F811
    r, plain, *_ = venue
    resp = await client.patch(_url(r, plain), json={"spice_level": 2})
    assert resp.status_code == 200, resp.text
    assert resp.json()["spice_level"] == 2
    resp = await client.patch(_url(r, plain), json={"spice_level": None})
    assert resp.json()["spice_level"] is None


async def test_spice_untouched_when_not_sent(client, venue):  # noqa: F811
    r, plain, *_ = venue
    await client.patch(_url(r, plain), json={"spice_level": 3})
    resp = await client.patch(_url(r, plain), json={"featured": True})
    assert resp.json()["spice_level"] == 3


@pytest.mark.parametrize("bad", [-1, 4, "hot"])
async def test_spice_outside_0_to_3_is_refused(client, venue, bad):  # noqa: F811
    r, plain, *_ = venue
    resp = await client.patch(_url(r, plain), json={"spice_level": bad})
    assert resp.status_code == 422
```

- [ ] **Step 2: Run it to see it fail**

Run: `docker compose build -q api-test && LLM_PROVIDER=mock docker compose run --rm api-test pytest -q tests/test_owner_spice.py`
Expected: FAIL (`spice_level` missing).

- [ ] **Step 3: Migration**

```python
"""Spice level per dish (smart waiter).

Revision ID: 0024_spice_level
Revises: 0023_serves
Create Date: 2026-12-13 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0024_spice_level"
down_revision: str | None = "0023_serves"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 0 none, 1 mild, 2 medium, 3 hot; NULL = the venue has not said.
    op.add_column("menu_item", sa.Column("spice_level", sa.SmallInteger(), nullable=True))
    op.create_check_constraint(
        "chk_menu_item_spice_level",
        "menu_item",
        "spice_level IS NULL OR spice_level BETWEEN 0 AND 3",
    )


def downgrade() -> None:
    op.drop_constraint("chk_menu_item_spice_level", "menu_item", type_="check")
    op.drop_column("menu_item", "spice_level")
```

- [ ] **Step 4: Model** — in `MenuItem.__table_args__` add

```python
        CheckConstraint(
            "spice_level IS NULL OR spice_level BETWEEN 0 AND 3",
            name="chk_menu_item_spice_level",
        ),
```

and after `serves_max` (import `SmallInteger` from `sqlalchemy` with the other column types):

```python
    # 0 none, 1 mild, 2 medium, 3 hot; None = the venue has not said (never shown as "not spicy").
    spice_level: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
```

- [ ] **Step 5: Schemas** — `OwnerMenuItemResponse` after `serves_max`: `spice_level: int | None = None`. `PatchMenuItemRequest` after `serves_max`: `spice_level: int | None = Field(default=None, ge=0, le=3, strict=True)` (strict so `"hot"` or `"2"` is a 422). Guest menu item schema (`schemas/guest.py` ~line 127, after `serves_max`): `spice_level: int | None = None`.

- [ ] **Step 6: Router** — in the owner response builder add `spice_level=item.spice_level,` after `serves_max=item.serves_max,`. In the patch handler, after the serves block:

```python
    if "spice_level" in payload.model_fields_set:  # sent as null clears it
        item.spice_level = payload.spice_level
```

- [ ] **Step 7: Run tests** — the Step 2 command, then `pytest -q tests/test_owner_serves.py` and the guest menu tests (`pytest -q -k "guest and menu"`). Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add services/api/alembic/versions/0024_spice_level.py services/api/src/models/menu.py services/api/src/schemas/owner.py services/api/src/schemas/guest.py services/api/src/routers/owner.py services/api/tests/test_owner_spice.py
git commit -m "feat(api): spice level per dish, set by owners and shown to guests"
```

---

### Task 2: Seed spice levels

**Files:**
- Modify: `data/seed/angeethi_house.json`, `tikka_town.json`, `noor_and_zaatar.json`, `kehwa_and_crumb.json`
- Modify: `scripts/seed.py` (create ~line 348, update ~line 380)
- Test: `services/api/tests/test_seed_spice.py`

- [ ] **Step 1: Write the failing test**

```python
"""Every demo dish has a spice level, and seeding stores it (smart waiter spec)."""

import json
from pathlib import Path

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select

from src.models.menu import MenuItem
from src.models.restaurant import Restaurant

SEEDS = ["angeethi_house", "tikka_town", "noor_and_zaatar", "kehwa_and_crumb"]


@pytest.mark.parametrize("name", SEEDS)
def test_every_dish_has_a_level(name):
    items = json.loads(Path(f"data/seed/{name}.json").read_text(encoding="utf-8"))["items"]
    assert all(i.get("spice_level") in (0, 1, 2, 3) for i in items), name


async def test_seed_stores_the_level(db_session):
    await seed_data(load_seed_data("data/seed/tikka_town.json"), db_session, rotate_qr=False)
    r = (
        await db_session.execute(select(Restaurant).where(Restaurant.slug == "tikka-town"))
    ).scalar_one()
    levels = (
        (await db_session.execute(select(MenuItem.spice_level).where(MenuItem.restaurant_id == r.id)))
        .scalars()
        .all()
    )
    assert levels and None not in levels
```

- [ ] **Step 2: Run it to see it fail** — `pytest -q tests/test_seed_spice.py`. Expected: FAIL.

- [ ] **Step 3: Add the levels to the JSON** with this one-off script from the repo root. Afterwards `git diff --stat data/seed` must show only added `spice_level` lines; if the files used other formatting, change the dump call to match before committing.

```python
import json
from pathlib import Path

LEVELS = {
    "angeethi_house": {"chicken_tikka": 2, "seekh_kebab": 2, "malai_boti": 1, "chicken_karahi": 3,
        "mutton_karahi": 3, "chicken_white_karahi": 1, "boneless_chicken_handi": 2,
        "makhni_handi": 1, "daal_mash": 2, "mix_sabzi": 2, "palak_paneer": 1,
        "chicken_biryani": 2, "mutton_pulao": 1},
    "tikka_town": {"lamb_chops": 1, "seekh_kebab": 2, "chicken_tikka": 2,
        "chicken_tikka_masala": 1, "lamb_karahi": 3, "chicken_balti": 2, "beef_nihari": 2,
        "tarka_dal": 1, "masala_fish_and_chips": 1, "chicken_tikka_pie": 1,
        "spiced_lancashire_hotpot": 1, "chips_and_curry_sauce": 1, "cheesy_chips_masala": 2,
        "sunday_roast": 1, "bombay_potatoes": 2, "samosa_chaat": 1, "keema_naan": 1},
    "noor_and_zaatar": {"chicken_machboos": 1, "lamb_machboos": 1, "thareed": 1,
        "mixed_grill": 1, "shish_tawook": 1, "mutton_biryani": 2, "lamb_kofta": 1,
        "muhammara": 2},
    "kehwa_and_crumb": {"chicken_pesto_melt": 1},
}
for name, levels in LEVELS.items():
    path = Path(f"data/seed/{name}.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    for item in data["items"]:
        item["spice_level"] = levels.get(item["key"], 0)  # unlisted dishes are not spicy
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
```

- [ ] **Step 4: `scripts/seed.py`** — in the `MenuItem(...)` create call add `spice_level=item_data.get("spice_level"),` after `serves_max=...`; in the update branch add `target_item.spice_level = item_data.get("spice_level")` after `target_item.serves_max = ...`.

- [ ] **Step 5: Run** `pytest -q tests/test_seed_spice.py` and `pytest -q -k seed`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add data/seed/*.json scripts/seed.py services/api/tests/test_seed_spice.py
git commit -m "feat(seed): spice levels for the four demo venues"
```

---

### Task 3: Waiter text — spice and group templates and detectors

**Files:**
- Modify: `services/api/src/services/waiter_text.py`
- Test: `services/api/tests/test_waiter_text.py` (append)

- [ ] **Step 1: Write the failing tests** (append; merge the imports with the file's existing ones)

```python
import pytest

from src.services.waiter_text import TEXT, is_spice_question, party_size, spice_word, wants_mild


@pytest.mark.parametrize(
    ("text", "n"),
    [
        ("we are 5", 5),
        ("table for 4 people", 4),
        ("for four people please", 4),
        ("ہم ۵ افراد ہیں", 5),
        ("ہم تین لوگ ہیں", 3),
        ("نحن أربعة أشخاص", 4),
        ("نحن 6", 6),
        ("what's your best dish", None),
        ("how many people does it serve", None),
        ("we are 99 people", None),  # outside 1..20
    ],
)
def test_party_size(text, n):
    assert party_size(text) == n


@pytest.mark.parametrize(
    "text", ["is it spicy?", "how hot is the karahi", "کیا یہ تیکھا ہے؟", "هل هو حار؟", "mild?"]
)
def test_spice_questions(text):
    assert is_spice_question(text)


def test_not_spice_questions():
    assert not is_spice_question("what's your best dish")


@pytest.mark.parametrize(
    "text", ["something not spicy", "any mild dishes?", "کم مرچ والی ڈش", "شيء غير حار"]
)
def test_wants_mild(text):
    assert wants_mild(text)


def test_spice_words_in_each_language():
    assert spice_word("en", "mild") == "mildly spicy"
    assert spice_word("ur", "hot") == "کافی تیکھا"
    assert spice_word("ar", "none") == "غير حار"


def test_new_templates_exist_in_every_language():
    keys = {"spice_level", "spice_unknown", "spice_mild_list", "spice_no_mild", "group",
            "group_none"}
    for lang in ("en", "ur", "ar"):
        assert keys <= TEXT[lang].keys(), lang
```

- [ ] **Step 2: Run to see it fail** — `pytest -q tests/test_waiter_text.py`. Expected: ImportError.

- [ ] **Step 3: Implement.** Add to each language in `TEXT` (en, then ur, then ar):

```python
        "spice_level": "{dish} is {level}.",
        "spice_unknown": "The venue hasn't said how spicy {dish} is — please ask a member of "
        "staff.",
        "spice_mild_list": "Not spicy or mild: {dishes}.",
        "spice_no_mild": "I don't have mild dishes listed — please ask a member of staff.",
        "group": "For {n} people: {dishes}.",
        "group_none": "I can't plan for your group from the menu details I have — please ask a "
        "member of staff.",
```

```python
        "spice_level": "{dish} {level} ہے۔",
        "spice_unknown": "ریستوران نے نہیں بتایا کہ {dish} کتنا تیکھا ہے — براہِ کرم عملے سے "
        "پوچھیں۔",
        "spice_mild_list": "کم تیکھی یا بغیر تیکھی ڈشیں: {dishes}۔",
        "spice_no_mild": "میرے پاس کم تیکھی ڈشوں کی فہرست نہیں — براہِ کرم عملے سے پوچھیں۔",
        "group": "{n} افراد کے لیے: {dishes}۔",
        "group_none": "مینو کی معلومات سے میں آپ کے گروپ کے لیے تجویز نہیں دے سکتا — براہِ کرم "
        "عملے سے پوچھیں۔",
```

```python
        "spice_level": "{dish} {level}.",
        "spice_unknown": "لم يحدد المطعم مدى حرارة {dish} — يُرجى سؤال أحد الموظفين.",
        "spice_mild_list": "أطباق غير حارة أو خفيفة: {dishes}.",
        "spice_no_mild": "لا توجد لدي أطباق خفيفة مُدرجة — يُرجى سؤال أحد الموظفين.",
        "group": "لـ{n} أشخاص: {dishes}.",
        "group_none": "لا أستطيع اقتراح طلب لمجموعتكم من معلومات القائمة — يُرجى سؤال أحد "
        "الموظفين.",
```

Below `TEXT`, add:

```python
SPICE_WORDS = ("none", "mild", "medium", "hot")  # index = menu_item.spice_level
SPICE: dict[str, dict[str, str]] = {
    "en": {"none": "not spicy", "mild": "mildly spicy", "medium": "medium spicy", "hot": "hot"},
    "ur": {"none": "تیکھا نہیں", "mild": "ہلکا تیکھا", "medium": "درمیانہ تیکھا", "hot": "کافی تیکھا"},
    "ar": {"none": "غير حار", "mild": "حار قليلاً", "medium": "متوسط الحرارة", "hot": "حار"},
}


def spice_word(language: str, word: str) -> str:
    return SPICE.get(language, SPICE["en"])[word]


_SPICE_EN = re.compile(r"\b(spic\w*|hot|mild\w*|chill?i\w*|heat)\b", re.IGNORECASE)
_SPICE_WORDS = ("تیکھا", "تیکھی", "مرچ", "مصالحہ", "مسالہ", "حار", "حارة", "حراق", "خفيف", "شطة")
_MILD_EN = re.compile(
    r"\b(mild\w*|non[- ]?spicy|no spice|less spicy|not (too |very )?(spicy|hot))\b",
    re.IGNORECASE,
)
_MILD_WORDS = ("کم مرچ", "بغیر مرچ", "کم تیکھ", "تیکھا نہ", "ہلکا", "غير حار", "خفيف", "بدون شطة")


def is_spice_question(text: str) -> bool:
    return bool(_SPICE_EN.search(text)) or any(w in text for w in _SPICE_WORDS)


def wants_mild(text: str) -> bool:
    return bool(_MILD_EN.search(text)) or any(w in text for w in _MILD_WORDS)


_COUNT_WORDS = {
    w: n
    for words in (
        "one two three four five six seven eight nine ten",
        "ایک دو تین چار پانچ چھ سات آٹھ نو دس",
        "واحد اثنان ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة عشرة",
    )
    for n, w in enumerate(words.split(), start=1)
} | {"اثنين": 2, "اربعة": 4}
_PEOPLE_EN = re.compile(r"\b(people|persons?|guests|of us|pax|we are|we're)\b", re.IGNORECASE)
_PEOPLE_WORDS = ("افراد", "لوگ", "بندے", "فرد", "ہم ", "أشخاص", "اشخاص", "شخص", "أفراد", "نحن")


def party_size(text: str) -> int | None:
    """How many the guest is ordering for: a number (any script) or a number word, with a
    people word anywhere in the message. 1..20 only; anything else is not a group question."""
    if not (_PEOPLE_EN.search(text) or any(w in text for w in _PEOPLE_WORDS)):
        return None
    for token in re.findall(r"\w+", text):
        n = int(token) if token.isdecimal() else _COUNT_WORDS.get(token.casefold())
        if n is not None:
            return n if 1 <= n <= 20 else None
    return None
```

(`int()` reads Urdu ۵ and Arabic-Indic ٥ digits: `str.isdecimal` and `int` accept every Unicode decimal digit.) If ruff flags RUF001 on a Unicode literal, follow the file's existing pattern (`–` escape or `# noqa: RUF001`).

- [ ] **Step 4: Run** `pytest -q tests/test_waiter_text.py`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/api/src/services/waiter_text.py services/api/tests/test_waiter_text.py
git commit -m "feat(waiter): spice and group wording in en/ur/ar, and the checks that spot them"
```

---

### Task 4: Spice in facts and the group planner

**Files:**
- Create: `services/api/src/services/waiter_plan.py`
- Modify: `services/api/src/services/guest_chat.py` (`waiter_facts`, `_card`, `_entry`)
- Test: `services/api/tests/test_waiter_plan.py`, `services/api/tests/test_waiter_facts.py` (append)

- [ ] **Step 1: Write the failing tests**

`tests/test_waiter_plan.py`:

```python
"""The group planner: code picks dishes and quantities; the model only phrases them."""

from src.services.waiter_plan import plan_for_group


def dish(i, serves="1", category="Grill", spice="mild", signature=False, most=False):
    return {"id": str(i), "name": f"D{i}", "price": "£1", "serves": serves, "sizes": [],
            "category": category, "spice": spice, "signature": signature,
            "most_ordered": most}


def test_covers_the_party_with_quantities():
    plan = plan_for_group([dish(1, signature=True), dish(2), dish(3)], 5)
    assert [(f["id"], q) for f, q in plan] == [("1", 2), ("2", 2), ("3", 1)]


def test_uses_the_upper_serving_bound_and_stops_when_covered():
    plan = plan_for_group([dish(1, serves="3–4"), dish(2, serves="2")], 4)
    assert [(f["id"], q) for f, q in plan] == [("1", 1)]


def test_signature_then_most_ordered_first():
    plan = plan_for_group([dish(1), dish(2, most=True), dish(3, signature=True)], 2)
    assert [f["id"] for f, _ in plan] == ["3", "2"]


def test_skips_drinks_desserts_breads_and_unknown_serves():
    facts = [dish(1, category="Drinks"), dish(2, category="Desserts"), dish(3, serves=None),
             dish(4, category="Breads"), dish(5)]
    assert [f["id"] for f, _ in plan_for_group(facts, 1)] == ["5"]


def test_mild_only_drops_medium_hot_and_unknown():
    facts = [dish(1, spice="hot"), dish(2, spice=None), dish(3, spice="none")]
    assert [f["id"] for f, _ in plan_for_group(facts, 1, mild_only=True)] == ["3"]


def test_nothing_to_plan_is_empty():
    assert plan_for_group([dish(1, category="Drinks")], 3) == []
```

Append to `tests/test_waiter_facts.py` — read the file's top first and use its own helper for building a `MenuItem` (shown here as `_item()`):

```python
def test_facts_carry_the_spice_word_never_the_number():
    item = _item()
    item.spice_level = 2
    [fact] = waiter_facts([item], language="en", default_language="en", currency="GBP",
                          most_ordered=set())
    assert fact["spice"] == "medium"
    item.spice_level = None
    [fact] = waiter_facts([item], language="en", default_language="en", currency="GBP",
                          most_ordered=set())
    assert fact["spice"] is None
```

- [ ] **Step 2: Run to see it fail** — `pytest -q tests/test_waiter_plan.py tests/test_waiter_facts.py`.

- [ ] **Step 3: Implement `waiter_plan.py`**

```python
"""Which dishes, and how many of each, cover a group: code decides, the model only phrases."""

from __future__ import annotations

# shortcut: menu categories are free text per venue, so non-mains are spotted by name;
# add a course field to menu_item if venues need precision.
_NOT_A_MAIN = ("drink", "dessert", "side", "bread", "tandoor", "coffee", "chai", "cold",
               "iced", "bakery", "juice")


def dish_serves(f: dict) -> str | None:
    """The dish's own figure, else its first size's."""
    return f["serves"] or next((s["serves"] for s in f["sizes"] if s["serves"]), None)


def _upper(serves: str | None) -> int | None:
    return int(serves.split("–")[-1]) if serves else None  # '3–4' -> 4


def plan_for_group(
    facts: list[dict], party: int, *, mild_only: bool = False, limit: int = 3
) -> list[tuple[dict, int]]:
    """Up to `limit` dishes with quantities whose servings add up to at least `party`."""
    pool = [
        f
        for f in facts
        if _upper(dish_serves(f))
        and not any(w in f["category"].casefold() for w in _NOT_A_MAIN)
        and not (mild_only and f.get("spice") not in ("none", "mild"))
    ]
    pool.sort(key=lambda f: (not f["signature"], not f["most_ordered"]))  # stable: menu order
    picks = pool[:limit]
    if not picks:
        return []
    qty = [0] * len(picks)
    covered, i = 0, 0
    while covered < party:  # round-robin, so a group of 5 gets 2+2+1, not 5 of one dish
        qty[i] += 1
        covered += _upper(dish_serves(picks[i]))
        i = (i + 1) % len(picks)
    return [(f, q) for f, q in zip(picks, qty, strict=True) if q]
```

- [ ] **Step 4: Facts** — in `guest_chat.py` import `SPICE_WORDS` from `waiter_text` and add to the dict in `waiter_facts`, after `"serves": dish_serves,` (rename the local `dish_serves` variable there to `own_serves` first, to avoid shadowing the new import):

```python
                "spice": SPICE_WORDS[item.spice_level] if item.spice_level is not None else None,
```

Delete `guest_chat._dish_serves`; import `from src.services.waiter_plan import dish_serves, plan_for_group` and use `dish_serves` in `_card` and `_entry`.

- [ ] **Step 5: Run** `pytest -q tests/test_waiter_plan.py tests/test_waiter_facts.py tests/test_waiter_route.py`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add services/api/src/services/waiter_plan.py services/api/src/services/guest_chat.py services/api/tests/test_waiter_plan.py services/api/tests/test_waiter_facts.py
git commit -m "feat(waiter): spice in the facts and a group planner that picks dishes and quantities"
```

---

### Task 5: Visit memory in Redis

**Files:**
- Create: `services/api/src/services/waiter_memory.py`
- Test: `services/api/tests/test_waiter_memory.py`

- [ ] **Step 1: Write the failing test**

```python
"""The waiter remembers the last 3 exchanges of a visit; Redis trouble means no memory."""

from src.services import waiter_memory


class FakeRedis:
    def __init__(self):
        self.lists, self.ttl = {}, {}

    async def lrange(self, key, start, end):
        return self.lists.get(key, [])[start:]  # callers always read to the end (-1)

    async def rpush(self, key, value):
        self.lists.setdefault(key, []).append(value)

    async def ltrim(self, key, start, end):
        self.lists[key] = self.lists[key][start:]

    async def expire(self, key, seconds):
        self.ttl[key] = seconds


async def test_keeps_the_last_three_for_two_hours(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(waiter_memory, "redis_client", fake)
    for n in range(5):
        await waiter_memory.remember("s1", {"q": f"q{n}", "a": "a", "ids": [], "safety": False})
    hist = await waiter_memory.load_history("s1")
    assert [h["q"] for h in hist] == ["q2", "q3", "q4"]
    assert fake.ttl["waiter:hist:s1"] == 7200
    assert await waiter_memory.load_history("other") == []


async def test_redis_down_is_no_memory_not_an_error(monkeypatch):
    class Down:
        async def lrange(self, *a):
            raise ConnectionError

        async def rpush(self, *a):
            raise ConnectionError

    monkeypatch.setattr(waiter_memory, "redis_client", Down())
    assert await waiter_memory.load_history("s1") == []
    await waiter_memory.remember("s1", {"q": "x", "a": "y", "ids": [], "safety": False})
```

- [ ] **Step 2: Run to see it fail** — `pytest -q tests/test_waiter_memory.py`.

- [ ] **Step 3: Implement**

```python
"""The waiter's memory of a visit: the last few exchanges, kept in Redis for 2 hours.

Allergy exchanges are stored without their words (only the dish ids, to resolve "it"), and the
caller never sends them to the model.
"""

from __future__ import annotations

import json
import logging

from src.redis_client import redis_client

logger = logging.getLogger(__name__)

KEEP = 3
TTL_SECONDS = 2 * 60 * 60


def _key(session_id: str) -> str:
    return f"waiter:hist:{session_id}"


async def load_history(session_id: str) -> list[dict]:
    try:
        raw = await redis_client.lrange(_key(session_id), -KEEP, -1)
        return [json.loads(r) for r in raw]
    except Exception:  # memory is a nicety: the guest still gets an answer
        logger.info("waiter memory unavailable")
        return []


async def remember(session_id: str, exchange: dict) -> None:
    key = _key(session_id)
    try:
        await redis_client.rpush(key, json.dumps(exchange, ensure_ascii=False))
        await redis_client.ltrim(key, -KEEP, -1)
        await redis_client.expire(key, TTL_SECONDS)
    except Exception:
        logger.info("waiter memory not saved")
```

- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/api/src/services/waiter_memory.py services/api/tests/test_waiter_memory.py
git commit -m "feat(waiter): remember the last three exchanges of a visit"
```

---

### Task 6: The chat flow — spice, groups and memory

**Files:**
- Modify: `services/api/src/services/guest_chat.py` (`WaiterAnswer`, `_system_prompt`, `code_answer`, `safety_answer`, `handle_guest_chat`; add `_by_id`, `group_text`, `spice_answer`)
- Test: `services/api/tests/test_waiter_route.py`

- [ ] **Step 1: Give the route tests an in-memory history.** In the `quiet` fixture add:

```python
    store: dict[str, list[dict]] = {}

    async def load(sid):
        return store.get(sid, [])

    async def keep(sid, exchange):
        store[sid] = (store.get(sid, []) + [exchange])[-3:]

    monkeypatch.setattr(guest_chat, "load_history", load)
    monkeypatch.setattr(guest_chat, "remember", keep)
```

- [ ] **Step 2: Write the failing tests** (append to `test_waiter_route.py`). They rely on Lamb Chops being Tikka Town's signature dish, which `test_grounded_model_reply_is_kept_with_its_dish` already does, and on its seeded spice level 1 (Task 2).

```python
async def test_follow_up_spice_question_means_the_dish_just_discussed(client, db_session):
    await _guest(client, db_session, *TIKKA)  # no model client: code answers
    first = await _ask(client, "what's your best dish")
    assert first["dishes"][0]["name"] == "Lamb Chops"
    out = await _ask(client, "is it spicy?")
    assert (out["reply"], out["source"]) == ("Lamb Chops is mildly spicy.", "code")
    assert out["dishes"][0]["name"] == "Lamb Chops"


async def test_mild_dishes_on_request(client, db_session):
    await _guest(client, db_session, *TIKKA)
    out = await _ask(client, "anything not spicy?")
    assert out["reply"].startswith("Not spicy or mild:")
    assert 1 <= len(out["dishes"]) <= 3


async def test_unknown_spice_says_ask_staff(client, db_session):
    r, _, _ = await _guest(client, db_session, *TIKKA)
    item = (
        await db_session.execute(
            select(MenuItem)
            .join(MenuTranslation)
            .where(MenuItem.restaurant_id == r.id, MenuTranslation.name == "Lamb Chops")
        )
    ).scalar_one()
    item.spice_level = None
    await db_session.flush()
    out = await _ask(client, "is the Lamb Chops spicy?")
    assert out["reply"] == (
        "The venue hasn't said how spicy Lamb Chops is — please ask a member of staff."
    )


async def test_group_plan_from_code_without_a_model(client, db_session):
    await _guest(client, db_session, *TIKKA)
    out = await _ask(client, "we are 4 people, what should we order?")
    assert out["reply"].startswith("For 4 people: ")
    assert out["source"] == "code"
    assert " × " in out["reply"]
    assert 1 <= len(out["dishes"]) <= 3


def _plan(messages) -> dict:
    return json.loads(messages[0]["content"].split("Group plan (JSON): ", 1)[1].split("\n")[0])


async def test_group_plan_reaches_the_model_and_its_quantities_are_grounded(
    client, db_session, model
):
    await _guest(client, db_session, *TIKKA)

    def reply(messages):
        plan = _plan(messages)
        dishes = ", ".join(f"{d['qty']} × {d['name']}" for d in plan["dishes"])
        return {"reply": f"For {plan['party']} of you: {dishes}.",
                "dish_ids": [d["id"] for d in plan["dishes"]], "topic": "menu"}

    fake = model(FakeModel(reply))
    out = await _ask(client, "we are 5")
    assert out["source"] == "model"
    assert [d["id"] for d in out["dishes"]] == [d["id"] for d in _plan(fake.calls[0])["dishes"]]


async def test_invented_quantity_in_a_group_reply_gets_the_code_plan(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel({"reply": "For 5 of you: 17 × Lamb Chops.", "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "we are 5")
    assert out["source"] == "code"
    assert out["reply"].startswith("For 5 people: ")


async def test_a_question_naming_a_dish_is_not_a_group_question(client, db_session):
    await _guest(client, db_session, *TIKKA)
    out = await _ask(client, "does the Lamb Chops serve 2 people?")
    assert not out["reply"].startswith("For 2 people")


async def test_earlier_turns_reach_the_model_but_never_allergy_turns(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    fake = model(FakeModel({"reply": "Lamb Chops.", "dish_ids": [], "topic": "menu"}))
    await _ask(client, "does the lamb chops have nuts?")  # code, never the model
    await _ask(client, "what's your best dish")
    await _ask(client, "and something else?")
    sent = fake.calls[-1]
    assert [m["role"] for m in sent] == ["system", "user", "assistant", "user"]
    assert all("nuts" not in m["content"] for m in sent[1:])
    assert sent[1]["content"] == "what's your best dish"


async def test_allergy_follow_up_names_the_dish_just_discussed(client, db_session):
    await _guest(client, db_session, *TIKKA)
    await _ask(client, "what's your best dish")
    out = await _ask(client, "is it safe for a nut allergy?")
    assert "Lamb Chops" in out["reply"]
    assert out["source"] == "code"
```

- [ ] **Step 3: Run to see them fail** — `pytest -q tests/test_waiter_route.py`.

- [ ] **Step 4: Implement in `guest_chat.py`.**

Imports: add `is_spice_question, party_size, spice_word, wants_mild` to the `waiter_text` import, and

```python
from src.services.waiter_memory import load_history, remember
```

`WaiterAnswer` gains a last field `safety: bool = False`.

Replace `_system_prompt` with:

```python
def _system_prompt(venue: str, language: str, facts: list[dict], group: dict | None) -> str:
    # Fixed on the server; the guest's words are only ever user messages.
    plan = (
        "The guest is ordering for a group. Group plan (JSON): "
        f"{json.dumps(group, ensure_ascii=False)}\n"
        "Suggest exactly the plan's dishes and quantities for the group size it gives.\n"
        if group
        else ""
    )
    return (
        f"You are the waiter at {venue}. Answer the guest's question about the menu in "
        f"{LANGUAGE_NAMES.get(language, 'English')}, warmly, in at most 3 short sentences "
        "meant to be spoken aloud. Use only the menu facts below. Earlier turns of this "
        "conversation may come first: 'it' or 'that' means the dish last discussed. Never "
        "invent or compute a price, size, serving size, quantity or any other number: repeat "
        "numbers exactly as written in the facts, in Latin digits. A dish's spice is none, "
        "mild, medium or hot; null means the venue has not said, so say so and suggest asking "
        "staff. Never say a dish is safe for an allergy. Never mention any other restaurant "
        "or the software you run on. Return JSON: "
        '{"reply": "<text>", "dish_ids": ["<id from the facts>"], '
        '"topic": "menu" | "allergy_safety" | "other"} with at most 3 dish_ids.\n'
        f"{plan}"
        f"Menu facts (JSON):\n{json.dumps(facts, ensure_ascii=False)}"
    )
```

Add after `_entry`:

```python
def _by_id(facts: list[dict], ids: list[str]) -> dict | None:
    return next((f for f in facts if ids and f["id"] == ids[0]), None)


def group_text(plan: list[tuple[dict, int]], party: int, language: str) -> str:
    dishes = separator(language).join(f"{q} × {_entry(f, language)}" for f, q in plan)
    return say(language, "group", n=str(party), dishes=dishes)


def spice_answer(
    message: str, facts: list[dict], last_ids: list[str], language: str
) -> tuple[str, list[str]] | None:
    """From data only: a named (or just-discussed) dish's level, or the mild dishes."""
    dish = _named_dish(message, facts)
    if dish is None and wants_mild(message):
        mild = sorted(
            (f for f in facts if f["spice"] in ("none", "mild")),
            key=lambda f: (not f["signature"], not f["most_ordered"]),
        )[:3]
        if not mild:
            return say(language, "spice_no_mild"), []
        listed = separator(language).join(_entry(f, language) for f in mild)
        return say(language, "spice_mild_list", dishes=listed), [f["id"] for f in mild]
    dish = dish or _by_id(facts, last_ids)
    if dish is None:
        return None
    if dish["spice"] is None:
        return say(language, "spice_unknown", dish=dish["name"]), [dish["id"]]
    level = spice_word(language, dish["spice"])
    return say(language, "spice_level", dish=dish["name"], level=level), [dish["id"]]
```

Change `code_answer`'s signature and head; keep its existing signature/most-ordered body after these lines:

```python
def code_answer(
    message: str,
    facts: list[dict],
    language: str,
    *,
    plan: list[tuple[dict, int]] | None = None,
    party: int | None = None,
    last_ids: list[str] | None = None,
) -> tuple[str, list[str]]:
    """When the model can't be used: the group plan, a spice answer, the best dishes, else
    ask staff."""
    if party is not None:
        if not plan:
            return say(language, "group_none"), []
        return group_text(plan, party, language), [f["id"] for f, _ in plan]
    if is_spice_question(message):
        found = spice_answer(message, facts, last_ids or [], language)
        if found:
            return found
    # ... existing signature / most-ordered body unchanged ...
```

In `safety_answer`, add a last parameter `last_ids: list[str] | None = None` and, after the `model_ids` fallback:

```python
    if dish is None:
        dish = _by_id(facts, last_ids or [])
```

Rename the current `handle_guest_chat` to `_answer`, add a keyword parameter `history: list[dict]`, and add the new wrapper:

```python
async def handle_guest_chat(
    *,
    inference: InferenceClient | None,
    db: AsyncSession,
    session: GuestSession,
    message: str,
) -> WaiterAnswer:
    history = await load_history(str(session.id))
    result = await _answer(
        inference=inference, db=db, session=session, message=message, history=history
    )
    # Allergy exchanges keep only their dish ids: the guest's words stay out of memory.
    await remember(
        str(session.id),
        {
            "q": "" if result.safety else message,
            "a": "" if result.safety else result.reply,
            "ids": [d["id"] for d in result.dishes],
            "safety": result.safety,
        },
    )
    return result
```

Inside `_answer`, replace the `answer` helper (right after `cards = ...`) with:

```python
    last_ids = next((h["ids"] for h in reversed(history) if h["ids"]), [])
    # "Does the karahi serve 2 people?" is about that dish, not a group.
    party = party_size(message) if _named_dish(message, facts) is None else None
    plan = plan_for_group(facts, party, mild_only=wants_mild(message)) if party else []
    group = (
        {
            "party": party,
            "dishes": [
                {"id": f["id"], "name": f["name"], "qty": q, "serves": dish_serves(f),
                 "price": f["price"]}
                for f, q in plan
            ],
        }
        if plan
        else None
    )

    def answer(reply: str, ids: list[str], source: str, safety: bool = False) -> WaiterAnswer:
        return WaiterAnswer(reply, [cards[i] for i in ids], source, safety)

    def fallback() -> WaiterAnswer:
        return answer(
            *code_answer(message, facts, language, plan=plan, party=party, last_ids=last_ids),
            "code",
        )
```

and then, in the rest of `_answer`:
- allergy branch: `return answer(*safety_answer(message, facts, [], language, last_ids), "code", True)`
- the model call's message list:

```python
            [
                {
                    "role": "system",
                    "content": _system_prompt(restaurant.name, language, facts, group),
                },
                *(
                    m
                    for h in history
                    if not h["safety"]
                    for m in (
                        {"role": "user", "content": h["q"]},
                        {"role": "assistant", "content": h["a"]},
                    )
                ),
                {"role": "user", "content": message},
            ],
```

- `if out is None: return fallback()`
- right after `ids = ...`: `if plan: ids = [f["id"] for f, _ in plan]  # code chose the dishes`
- both safety replacements: `answer(*safety_answer(message, facts, ids, language, last_ids), "code", True)`
- grounding:

```python
    grounding = [{k: v for k, v in f.items() if k != "id"} for f in facts]
    if plan:  # the group size and quantities are code's numbers too
        grounding.append({"party": party, "qty": [q for _, q in plan]})
```

- the number-check failure: `return fallback()`

- [ ] **Step 5: Run** `pytest -q tests/test_waiter_route.py tests/test_waiter_facts.py tests/test_waiter_text.py tests/test_waiter_plan.py tests/test_waiter_memory.py`. Expected: PASS. Then ruff check and format.

- [ ] **Step 6: Commit**

```bash
git add services/api/src/services/guest_chat.py services/api/tests/test_waiter_route.py
git commit -m "feat(waiter): answer spice and group questions from data and remember the visit"
```

---

### Task 7: The mock model learns spice, follow-ups and groups

**Files:**
- Modify: `services/inference/mock/src/canned.py` (`waiter_reply`, constants near `_WAITER_SAYS`)
- Test: `services/inference/mock/tests/test_waiter.py` (append)

- [ ] **Step 1: Write the failing tests** (append; merge imports)

```python
import json

from src.canned import waiter_reply

FACTS = [
    {"id": "a", "name": "Lamb Chops", "serves": "1", "sizes": [], "signature": True,
     "spice": "mild", "price": "£14.50"},
    {"id": "b", "name": "Lamb Karahi", "serves": "1", "sizes": [], "signature": False,
     "spice": "hot", "price": "£12.00"},
]


def _system(lang="English", group=None):
    plan = f"Group plan (JSON): {json.dumps(group, ensure_ascii=False)}\n" if group else ""
    return {"role": "system",
            "content": f"You are the waiter. Answer in {lang}, warmly.\n{plan}"
                       f"Menu facts (JSON):\n{json.dumps(FACTS, ensure_ascii=False)}"}


def test_spice_of_the_named_dish():
    out = waiter_reply([_system(), {"role": "user", "content": "is the Lamb Karahi spicy?"}])
    assert (out["reply"], out["dish_ids"]) == ("Lamb Karahi is hot.", ["b"])


def test_it_means_the_dish_in_the_last_answer():
    out = waiter_reply([
        _system(),
        {"role": "user", "content": "anything with lamb?"},
        {"role": "assistant", "content": "Try our Lamb Karahi."},
        {"role": "user", "content": "is it spicy?"},
    ])
    assert out["reply"] == "Lamb Karahi is hot."


def test_group_plan_is_repeated_with_its_quantities():
    group = {"party": 3, "dishes": [{"id": "a", "name": "Lamb Chops", "qty": 2},
                                    {"id": "b", "name": "Lamb Karahi", "qty": 1}]}
    out = waiter_reply([_system(group=group), {"role": "user", "content": "we are 3"}])
    assert out["reply"] == "For 3 people: 2 × Lamb Chops, 1 × Lamb Karahi."
    assert out["dish_ids"] == ["a", "b"]


def test_urdu_group_and_spice():
    group = {"party": 4, "dishes": [{"id": "a", "name": "Lamb Chops", "qty": 4}]}
    out = waiter_reply([_system("Urdu", group), {"role": "user", "content": "ہم 4 افراد ہیں"}])
    assert out["reply"] == "4 افراد کے لیے: 4 × Lamb Chops۔"
    out = waiter_reply([_system("Urdu"), {"role": "user", "content": "کیا یہ تیکھا ہے؟"}])
    assert out["reply"] == "Lamb Chops ہلکا تیکھا ہے۔"
```

(The API's prompt says `in Urdu` / `in Arabic`, which the mock's language check reads.)

- [ ] **Step 2: Run to see it fail** — mock test command at the top.

- [ ] **Step 3: Implement.** Near `_WAITER_SAYS` in `canned.py` (import `re` if missing):

```python
_SPICE_Q = re.compile(r"spic|hot|mild|تیکھ|مرچ|حار|خفيف", re.IGNORECASE)
_SPICE_SAYS = {  # mirrors services/api/src/services/waiter_text.py
    "en": ("{name} is {level}.",
           {"none": "not spicy", "mild": "mildly spicy", "medium": "medium spicy", "hot": "hot"}),
    "ur": ("{name} {level} ہے۔",
           {"none": "تیکھا نہیں", "mild": "ہلکا تیکھا", "medium": "درمیانہ تیکھا",
            "hot": "کافی تیکھا"}),
    "ar": ("{name} {level}.",
           {"none": "غير حار", "mild": "حار قليلاً", "medium": "متوسط الحرارة", "hot": "حار"}),
}
_GROUP_SAYS = {"en": "For {n} people: {dishes}.", "ur": "{n} افراد کے لیے: {dishes}۔",
               "ar": "لـ{n} أشخاص: {dishes}."}
_SEP = {"en": ", ", "ur": "، ", "ar": "، "}
```

In `waiter_reply`, after the `invent a number` hook and before `dish = next(...)`:

```python
        group = re.search(r"Group plan \(JSON\): (.*)\n", head)
        if group:
            plan = json.loads(group.group(1))
            dishes = _SEP[lang].join(f"{d['qty']} × {d['name']}" for d in plan["dishes"])
            return {"reply": _GROUP_SAYS[lang].format(n=plan["party"], dishes=dishes),
                    "dish_ids": [d["id"] for d in plan["dishes"]], "topic": "menu"}
        if _SPICE_Q.search(question):
            earlier = " ".join(m["content"] for m in messages if m.get("role") == "assistant")
            named = [f for f in facts if f["name"] in question] or [
                f for f in facts if f["name"] in earlier
            ]
            dish = named[0] if named else next((f for f in facts if f["signature"]), None)
            if dish and dish.get("spice"):
                text, levels = _SPICE_SAYS[lang]
                reply = text.format(name=dish["name"], level=levels[dish["spice"]])
                return {"reply": reply, "dish_ids": [dish["id"]], "topic": "menu"}
```

The existing best/serves body stays after this.

- [ ] **Step 4: Run** the mock tests (all, old and new). Expected: PASS. Then ruff check and format.

- [ ] **Step 5: Commit**

```bash
git add services/inference/mock/src/canned.py services/inference/mock/tests/test_waiter.py
git commit -m "feat(mock): the demo waiter answers spice, follow-up and group questions"
```

---

### Task 8: Guest dish sheet shows the spice level

**Files:**
- Modify: `apps/guest-web/src/i18n/types.ts`, `en.ts`, `ur.ts`, `ar.ts` (`dish` section)
- Modify: `apps/guest-web/src/components/DishSheet.tsx` (item type ~line 21; after the serves line ~163)
- Test: `apps/guest-web/src/components/DishSheet.test.tsx` (append; read its fixtures first)

- [ ] **Step 1: Write the failing test** — using the existing file's render props and item fixture (shown as `baseProps` / `baseItem`; use the real names):

```tsx
it("shows the spice level when the venue set one, and nothing when it did not", () => {
  const { rerender } = render(<DishSheet {...baseProps} item={{ ...baseItem, spice_level: 1 }} />);
  expect(screen.getByText("Mild")).toBeTruthy();
  rerender(<DishSheet {...baseProps} item={{ ...baseItem, spice_level: null }} />);
  expect(screen.queryByText("Mild")).toBeNull();
});
```

- [ ] **Step 2: Run to see it fail** — `cd apps/guest-web && npx vitest run src/components/DishSheet.test.tsx`.

- [ ] **Step 3: Implement.**
- `types.ts`, `dish` section: `/** By menu_item.spice_level 0..3. */ spice: [string, string, string, string];`
- `en.ts` dish: `spice: ["Not spicy", "Mild", "Medium spicy", "Hot"],`
- `ur.ts` dish: `spice: ["تیکھا نہیں", "ہلکا تیکھا", "درمیانہ تیکھا", "کافی تیکھا"],`
- `ar.ts` dish: `spice: ["غير حار", "حار قليلاً", "متوسط الحرارة", "حار"],`
- `DishSheet.tsx` item type: `spice_level?: number | null;` and right after the serves `<p>`:

```tsx
        {item.spice_level != null && dict.dish.spice[item.spice_level] && (
          <p className="text-sm text-ink-muted">{dict.dish.spice[item.spice_level]}</p>
        )}
```

- [ ] **Step 4: Run** the DishSheet test and `npx vitest run src/i18n`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/guest-web/src/i18n apps/guest-web/src/components/DishSheet.tsx apps/guest-web/src/components/DishSheet.test.tsx
git commit -m "feat(guest): dish sheet shows the venue's spice level"
```

---

### Task 9: Language chip in the chat

**Files:**
- Create: `apps/guest-web/src/lib/switch-language.ts`, `switch-language.test.ts`
- Modify: `apps/guest-web/src/components/chat-panel.tsx`, `chat-panel.test.tsx`
- Modify: `apps/guest-web/src/i18n/types.ts`, `en.ts`, `ur.ts`, `ar.ts` (`ui.waiterSwitchLanguage`)

- [ ] **Step 1: Write the failing tests**

`switch-language.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { pathInLanguage } from "./switch-language";

describe("pathInLanguage", () => {
  it("swaps only the leading language segment", () => {
    expect(pathInLanguage("/en/menu", "ur")).toBe("/ur/menu");
    expect(pathInLanguage("/ar/orders/123", "en")).toBe("/en/orders/123");
    expect(pathInLanguage("/en", "ar")).toBe("/ar");
  });
});
```

In `chat-panel.test.tsx`, replace the `vi.mock("./BrandShell", ...)` line with a mutable venue:

```tsx
const venue = vi.hoisted(() => ({ slug: "angeethi-house", name: "Tikka Town", languages: ["en"] as string[] }));
vi.mock("./BrandShell", () => ({ useVenue: () => venue }));
```

In `afterEach` add `venue.languages = ["en"]; sessionStorage.clear();`, and add these tests:

```tsx
  it("offers the venue's other language and switches the visit to it, keeping the chat", async () => {
    venue.languages = ["en", "ur"];
    const fetchMock = vi.fn(async (url: string) =>
      url === "/api/guest/chat" ? new Response(JSON.stringify(reply)) : new Response("{}"),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await screen.findByText(reply.reply);
    fireEvent.click(screen.getByRole("button", { name: "اردو" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/guest/session", expect.objectContaining({ method: "PATCH" })),
    );
    const [, init] = fetchMock.mock.calls.find(([u]) => u === "/api/guest/session")!;
    expect(JSON.parse(String((init as unknown as RequestInit).body))).toEqual({ language: "ur" });
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("mise:waiter:angeethi-house")!).open).toBe(true));
    const kept = JSON.parse(sessionStorage.getItem("mise:waiter:angeethi-house")!);
    expect(kept.messages.at(-1).text).toBe(reply.reply);
  });

  it("shows no language chip for a one-language venue", async () => {
    render(<ChatPanel locale="en" />);
    open();
    await screen.findByPlaceholderText(/Ask about dishes/);
    expect(screen.queryByRole("button", { name: "اردو" })).toBeNull();
  });

  it("reopens with the kept conversation after a language switch", async () => {
    sessionStorage.setItem(
      "mise:waiter:angeethi-house",
      JSON.stringify({ open: true, messages: [{ sender: "assistant", text: "Kept answer", dishes: [] }] }),
    );
    render(<ChatPanel locale="en" />);
    expect(await screen.findByText("Kept answer")).toBeTruthy();
  });
```

(jsdom logs "Not implemented: navigation" for `location.assign`; it does not throw, and the test checks the PATCH and the kept chat instead.)

- [ ] **Step 2: Run to see them fail** — `npx vitest run src/lib/switch-language.test.ts src/components/chat-panel.test.tsx`.

- [ ] **Step 3: Implement.**

`switch-language.ts`:

```ts
/** The same page in another language: only the leading /en, /ur or /ar segment changes. */
export const pathInLanguage = (path: string, code: string) => path.replace(/^\/[a-z]{2}(?=\/|$)/, `/${code}`);
```

i18n `ui.waiterSwitchLanguage` (types: `waiterSwitchLanguage: string;`): en `"Talk in another language"`, ur `"دوسری زبان میں بات کریں"`, ar `"تحدث بلغة أخرى"`.

`chat-panel.tsx`:
- imports: `useVenue` from `./BrandShell` (already imported for the venue name; add it if not), `LANGUAGE_NAMES, isGuestLanguage` from `../i18n/languages`, `pathInLanguage` from `../lib/switch-language`.
- inside the component, with the other hooks (before the `if (hidden) return null;` line — hooks must not follow it):

```tsx
  const venue = useVenue();
  const otherLanguages = (venue.languages ?? []).filter((l) => l !== locale && isGuestLanguage(l));
  const chatKey = `mise:waiter:${venue.slug}`;
  const restoredRef = useRef(false);
```

- restore once after mount, and keep it in step (both before `if (hidden)`):

```tsx
  useEffect(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(chatKey) ?? "null");
      if (kept?.messages) setMessages(kept.messages);
      if (kept?.open) setIsOpen(true);
    } catch {
      // Storage blocked or corrupt: start a fresh chat.
    }
    restoredRef.current = true;
  }, [chatKey]);

  useEffect(() => {
    if (!restoredRef.current) return; // never overwrite the kept chat before it is read
    try {
      sessionStorage.setItem(chatKey, JSON.stringify({ open: false, messages }));
    } catch {
      // Storage blocked: the chat just won't survive a reload.
    }
  }, [messages, chatKey]);
```

- the switch (with the other handlers):

```tsx
  /** The guest's other language for the rest of the visit: the server checks the venue offers it. */
  const switchLanguage = async (code: string) => {
    stopListening();
    setListening(false);
    stopSpeaking();
    const res = await fetch("/api/guest/session", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: code }),
    }).catch(() => null);
    if (!res?.ok) return;
    try {
      sessionStorage.setItem(chatKey, JSON.stringify({ open: true, messages }));
    } catch {
      // Storage blocked: the page still switches, with a fresh chat.
    }
    window.location.assign(pathInLanguage(window.location.pathname, code) + window.location.search);
  };
```

- render next to the mic button, inside the same row wrapper:

```tsx
              {otherLanguages.length > 0 && (
                <div role="group" aria-label={dict.ui.waiterSwitchLanguage} className="flex gap-2">
                  {otherLanguages.map((code) => (
                    <button
                      key={code}
                      type="button"
                      lang={code}
                      onClick={() => void switchLanguage(code)}
                      className="min-h-11 rounded-full border border-line px-3 text-sm font-medium text-ink hover:bg-paper-2"
                    >
                      {LANGUAGE_NAMES[code]}
                    </button>
                  ))}
                </div>
              )}
```

- [ ] **Step 4: Run** the Step 2 command, then the whole guest suite `npx vitest run`, `npx tsc --noEmit`, `npx eslint src --quiet`. Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add apps/guest-web/src/lib/switch-language.ts apps/guest-web/src/lib/switch-language.test.ts apps/guest-web/src/components/chat-panel.tsx apps/guest-web/src/components/chat-panel.test.tsx apps/guest-web/src/i18n
git commit -m "feat(guest): switch to the venue's other language inside the waiter chat"
```

---

### Task 10: Owner spice picker

**Files:**
- Create: `apps/owner-web/src/components/SpiceEditor.tsx`, `SpiceEditor.test.tsx`
- Modify: `apps/owner-web/src/app/(dashboard)/menu/page.tsx` (item type ~line 31; after the Serves block ~line 241)

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SpiceEditor } from "./SpiceEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const body = (call: unknown) => JSON.parse(String((call as [string, RequestInit])[1].body));

describe("SpiceEditor", () => {
  it("saves the chosen level and can clear it", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const onSaved = vi.fn();
    render(<SpiceEditor slug="tikka-town" itemId="d1" level={null} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Spice level"), { target: { value: "3" } });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("/api/restaurants/tikka-town/menu-items/d1");
    expect(body(fetchMock.mock.calls[0])).toEqual({ spice_level: 3 });
    fireEvent.change(screen.getByLabelText("Spice level"), { target: { value: "" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(body(fetchMock.mock.calls[1])).toEqual({ spice_level: null });
  });

  it("says when saving fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<SpiceEditor slug="s" itemId="d1" level={1} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("Spice level"), { target: { value: "2" } });
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run to see it fail** — `cd apps/owner-web && npx vitest run src/components/SpiceEditor.test.tsx`.

- [ ] **Step 3: Implement `SpiceEditor.tsx`**

```tsx
"use client";

import React, { useState } from "react";

const LEVELS = ["None", "Mild", "Medium", "Hot"];

interface SpiceEditorProps {
  slug: string;
  itemId: string;
  level: number | null;
  onSaved: () => void;
}

/** How hot a dish is; the waiter repeats it and never guesses when it is not set. */
export function SpiceEditor({ slug, itemId, level, onSaved }: SpiceEditorProps) {
  const [value, setValue] = useState(level == null ? "" : String(level));
  const [error, setError] = useState<string | null>(null);

  const save = async (next: string) => {
    setValue(next);
    setError(null);
    const res = await fetch(`/api/restaurants/${slug}/menu-items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spice_level: next === "" ? null : Number(next) }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Spice level not saved. Try again.");
      return;
    }
    onSaved();
  };

  return (
    <div className="space-y-2 py-2">
      <label className="flex items-center gap-3 text-sm text-ink">
        <span>Spice level</span>
        <select
          aria-label="Spice level"
          value={value}
          onChange={(e) => void save(e.target.value)}
          className="rounded-lg border border-line bg-card px-2 py-1"
        >
          <option value="">Not set</option>
          {LEVELS.map((label, i) => (
            <option key={label} value={String(i)}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Mount it.** In `menu/page.tsx` add `spice_level: number | null;` to the item type, import `SpiceEditor`, and after the Serves `<details>` block:

```tsx
            {slug && (
              <details className="px-5 pb-2">
                <summary className="cursor-pointer text-sm font-semibold text-ink">Spice</summary>
                <SpiceEditor
                  key={String(item.spice_level)}
                  slug={slug}
                  itemId={item.id}
                  level={item.spice_level}
                  onSaved={loadMenuItems}
                />
              </details>
            )}
```

- [ ] **Step 5: Run** the owner suite `npx vitest run`, `npx tsc --noEmit`, `npx eslint src --quiet`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/owner-web/src/components/SpiceEditor.tsx apps/owner-web/src/components/SpiceEditor.test.tsx "apps/owner-web/src/app/(dashboard)/menu/page.tsx"
git commit -m "feat(owner): set each dish's spice level"
```

---

### Task 11: End-to-end check, docs and full verification

**Files:**
- Create: `e2e/smart-waiter.spec.ts`
- Modify: `README.md` (voice waiter bullets, ~line 26)

- [ ] **Step 1: Start the stack on fresh data** (mock only):

```bash
docker compose --profile edge --profile test down -v
LLM_PROVIDER=mock DEMO_MODE=true docker compose up -d --build api inference
docker compose exec -T api alembic upgrade head
docker compose exec -T api python scripts/seed.py
docker compose exec -T api python scripts/simulate.py
```

Run the guest and owner apps locally (`API_URL=http://127.0.0.1:8000 npx next dev -H 0.0.0.0 -p 3000` in `apps/guest-web`, `-p 3001` in `apps/owner-web`); restart them if they were already running.

- [ ] **Step 2: Write the e2e test.** Angeethi House offers English and Urdu; its signature dish is Chicken Tikka (spice 2 after Task 2). The Urdu placeholder and send text are `ui.chatPlaceholder` and `ui.chatSend` in `apps/guest-web/src/i18n/ur.ts`.

```ts
import { expect, test } from "@playwright/test";
import { ANGEETHI, clearDemoLimits, openTable, openTableMenu, venueTables } from "./helpers";

test.beforeEach(() => clearDemoLimits());

test("Angeethi House: follow-up spice question, language switch keeps the chat, group plan", async ({ page }) => {
  const table = Object.values(await venueTables(ANGEETHI)).find((t) => t.kind !== "counter")!;
  await openTable(ANGEETHI, table.label);
  await openTableMenu(page, table.qr_token, "en");

  await page.getByRole("button", { name: "Ask Angeethi House" }).click();
  const ask = async (text: string) => {
    await page.getByPlaceholder(/Ask about dishes|کھانوں اور اجزاء/).fill(text);
    await page.getByRole("button", { name: /^(Send|بھیجیں)$/ }).click();
  };

  await ask("what's your best dish");
  await expect(page.getByText(/Chicken Tikka/).first()).toBeVisible();
  await ask("is it spicy?");
  await expect(page.getByText("Chicken Tikka is medium spicy.")).toBeVisible();

  await page.getByRole("button", { name: "اردو" }).click();
  await page.waitForURL(/\/ur\//);
  await expect(page.getByText("Chicken Tikka is medium spicy.")).toBeVisible(); // the chat was kept
  await ask("ہم 4 افراد ہیں");
  await expect(page.getByText(/^4 افراد کے لیے:/)).toBeVisible();
});
```


- [ ] **Step 3: Run it** — the e2e command at the top. Expected: PASS. Then the full e2e suite once (reset data first if earlier runs left tables open with unpaid bills).

- [ ] **Step 4: README.** In the voice waiter section add one bullet each, describing only what is implemented and tested:
  - dishes carry an owner-set spice level, shown on the dish sheet; the waiter answers "is it spicy?" and "something mild" from it, and says to ask staff when the level is not set;
  - "we are 5" gets dishes and quantities chosen by code from serving sizes; the model only phrases them;
  - the waiter remembers the last three exchanges of a visit for two hours; allergy exchanges are kept without their words and never sent to the model;
  - a guest can switch to the venue's other language inside the chat, and the conversation stays.

- [ ] **Step 5: Full verification.** Everything must pass:
  - API: `docker compose build -q api-test && LLM_PROVIDER=mock docker compose run --rm api-test pytest -q`
  - ruff check + format check
  - mock tests
  - `cd apps/guest-web && npx vitest run && npx tsc --noEmit && npx eslint src --quiet`; the same in `apps/owner-web`
  - `pnpm -r lint`
  - `bash scripts/check_branding.sh`
  - the full e2e suite

- [ ] **Step 6: Commit and push**

```bash
git add e2e/smart-waiter.spec.ts README.md
git commit -m "test(e2e): spice follow-up, language switch and group plan; README"
git push -u origin feat/smart-waiter
```

Open a PR (base `feat/voice-waiter`, or `main` once PR #8 is merged) only when the user asks.
