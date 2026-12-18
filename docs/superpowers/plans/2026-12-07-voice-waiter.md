# Voice Waiter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the guest menu assistant into the venue's waiter. Guests talk to it in the page language. It answers from server-built facts (serving sizes, best sellers, real prices in the venue's currency) and shows a dish card per dish it names (price, serving size, "Top pick"), with "See {dish}" and "Add {dish}" buttons that reuse the menu's own sheet and "+" behaviour. The waiter itself never changes the cart; only the guest's tap does.

**Architecture:**
- Serving sizes are new nullable columns on dishes and sizes. They are seeded for all four venues and edited through the existing owner dish PATCH.
- The guest chat route (`POST /api/guest/chat`, `services/api/src/services/guest_chat.py`) builds a facts list per question and asks the model for JSON: `reply`, `dish_ids`, `topic`.
- Code replaces the model's answer for allergy questions, for any number not found in the facts, and when the model fails or a limit is hit.
- Speech runs only in the browser (Web Speech API), inside the existing chat panel.

**Tech Stack:** FastAPI, async SQLAlchemy 2.0, Alembic, Postgres 16, pytest (in Docker); Next.js 15, React, Vitest, Playwright; mock inference server (`services/inference/mock`).

**Spec:** `docs/superpowers/specs/2026-12-07-voice-waiter-design.md`

**Branch:** `feat/voice-waiter`. It already exists, with the spec committed. Never commit to main.

---

## Ground rules for every task

**Running checks.** `make` is not installed in Git Bash on this machine. Use the direct recipes:
- Python tests: `docker compose build api-test && docker compose run --rm api-test pytest <path> -v`. The image copies `src/`, `tests/`, `scripts/` and `data/`, so rebuild after every change.
- TypeScript tests: `pnpm --filter guest-web exec vitest run <path>` or `pnpm --filter owner-web exec vitest run <path>`.
- Lint: `uv run --project services/api ruff check services/ scripts/`, then `uv run --project services/api ruff format --check services/ scripts/`, then `pnpm -r lint`.
- If `docker info` fails, start Docker Desktop and wait until `docker info` succeeds.

**Model safety.**
- Never read `.env`. Every stack you start uses `LLM_PROVIDER=mock DEMO_MODE=true`.
- The model never decides allergen safety and never produces numbers.
- Never send guest allergens, preferences, the session id or the table id to the model.

**Code rules.**
- Async relationships are `lazy="raise"`. Load every relationship you read with `selectinload`.
- Urdu and Arabic pages are right-to-left. Use `start`/`end` and `ms-`/`me-`, never `left`/`right`. Money and numbers stay in Latin digits.

**Commits.** Make one logical change per commit. End each message with the attribution lines from the session's system reminder, if there is one.

## Decisions this plan makes explicit (the spec leaves them open)

1. **Limits still stop the model; the guest still gets an answer.** Over the per-session limit or past the daily cap, the model is not called. The guest gets the code-built answer with HTTP 200, not 429/503. A missing model client also gives the code-built answer: the route uses `get_optional_inference_client`.
2. **Allergy questions never reach the model.** When the keyword list matches, the route returns the fixed safety text and makes no model call. A model reply with `topic == "allergy_safety"` is also replaced by the safety text.
3. **Which dish the safety text names.** It names the first dish whose name appears in the guest's message. If none does, it names the first valid dish id from the model. If there is neither, the text names no dish.
4. **Response shape.** `{"reply": str, "dishes": [{"id", "name", "price", "serves", "signature"}], "source": "model" | "code"}`. Card fields come from the facts, never from the model's text. The buttons read "See {dish}" and "Add {dish}" (the menu's existing `ui.addDish` string), so screen readers can tell several cards apart.
5. **Dish ids stay out of the number check.** The number check (`numbers_grounded`) gets the facts without `id`, because UUIDs contain digits.
6. **Guests see serving sizes too.** The guest dish sheet shows "Serves 2" or "Serves 3–4", per size or for the dish when it has no sizes.
7. **Sized dishes carry the figure on their sizes.** The dish-level figure stays null; unsized dishes carry it on the dish.

## File map

**Create:**
- `services/api/alembic/versions/0023_serves.py`: the columns and a check constraint on both tables.
- `services/api/src/services/waiter_text.py`: fixed replies and allergen names (en/ur/ar), plus the allergy and "best" keyword checks.
- `services/api/tests/test_serves.py`, `test_seed_serves.py`, `test_owner_serves.py`, `test_waiter_text.py`, `test_waiter_facts.py`, `test_waiter_route.py`.
- `apps/owner-web/src/components/ServesEditor.tsx`, plus `ServesEditor.test.tsx`.
- `apps/guest-web/src/lib/speech.ts`, plus `speech.test.ts`.
- `apps/guest-web/src/lib/serves.ts`, plus `serves.test.ts`.
- `apps/guest-web/src/components/chat-panel.test.tsx`.
- `e2e/voice-waiter.spec.ts`.

**Modify:**
- `services/api/src/models/menu.py`: columns and constraints on `MenuItem` and `MenuItemOption`.
- `scripts/seed.py`: write the serving sizes for dishes and sizes.
- `data/seed/{angeethi_house,kehwa_and_crumb,tikka_town,noor_and_zaatar}.json`: `serves_min` / `serves_max`.
- `services/api/src/schemas/owner.py`: `OwnerSize`, serves fields and a validator.
- `services/api/src/routers/owner.py`: load options, return sizes, save serves.
- `services/api/src/services/menu_ingest.py`: load options for the response.
- `services/api/src/schemas/guest.py`: chat response and model result; `serves_*` on guest menu item and option.
- `services/api/src/services/guest_chat.py`: rewritten as the waiter.
- `services/api/src/routers/guest.py`: chat route; serves in the guest menu.
- `services/inference/mock/src/canned.py`: canned waiter replies.
- `packages/api-client/openapi.json` and `packages/api-client/src/generated/schema.d.ts`: regenerated.
- `apps/owner-web/src/app/(dashboard)/menu/page.tsx` and `page.test.tsx`: the Serves editor.
- `apps/guest-web/src/i18n/{types,en,ur,ar}.ts`: new keys.
- `apps/guest-web/src/components/DishSheet.tsx`: the serves line.
- `apps/guest-web/src/components/chat-panel.tsx`: the voice waiter UI.
- `apps/guest-web/src/app/[lang]/menu/page.tsx`: `onSeeDish`, `onAddDish` and the serves fields on its types.
- `README.md`: a voice waiter section with the speech limits.

**Delete:**
- `services/api/tests/test_guest_chat_menu.py`. Its three behaviours move to `test_waiter_facts.py`.

---

### Task 1: Serving-size columns and constraint

**Files:**
- Create: `services/api/alembic/versions/0023_serves.py`
- Modify: `services/api/src/models/menu.py` (`MenuItem.__table_args__` and columns near line 115; `MenuItemOption.__table_args__` and columns near line 185)
- Test: `services/api/tests/test_serves.py`

- [ ] **Step 1: Write the failing test**

```python
"""A dish and a size carry an optional serving size; max is never below min (voice waiter spec)."""

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from src.models.menu import MenuItem, MenuItemOption
from src.models.restaurant import Restaurant


async def _angeethi(db_session) -> Restaurant:
    await seed_data(load_seed_data("data/seed/angeethi_house.json"), db_session, rotate_qr=False)
    return (
        await db_session.execute(select(Restaurant).where(Restaurant.slug == "angeethi-house"))
    ).scalar_one()


async def _first_item(db_session) -> MenuItem:
    r = await _angeethi(db_session)
    return (
        (
            await db_session.execute(
                select(MenuItem).where(MenuItem.restaurant_id == r.id).order_by(MenuItem.sort_order)
            )
        )
        .scalars()
        .first()
    )


async def _first_option(db_session) -> MenuItemOption:
    r = await _angeethi(db_session)
    return (
        (
            await db_session.execute(
                select(MenuItemOption)
                .join(MenuItem, MenuItem.id == MenuItemOption.menu_item_id)
                .where(MenuItem.restaurant_id == r.id)
            )
        )
        .scalars()
        .first()
    )


async def test_dish_serves_round_trip(db_session):
    item = await _first_item(db_session)
    item.serves_min, item.serves_max = 3, 4
    await db_session.flush()
    row = (
        await db_session.execute(
            select(MenuItem.serves_min, MenuItem.serves_max).where(MenuItem.id == item.id)
        )
    ).one()
    assert tuple(row) == (3, 4)


async def test_size_serves_round_trip(db_session):
    opt = await _first_option(db_session)
    opt.serves_min, opt.serves_max = 2, None
    await db_session.flush()
    row = (
        await db_session.execute(
            select(MenuItemOption.serves_min, MenuItemOption.serves_max).where(
                MenuItemOption.id == opt.id
            )
        )
    ).one()
    assert tuple(row) == (2, None)


@pytest.mark.parametrize(("lo", "hi"), [(3, 2), (None, 2), (0, None)])
async def test_bad_dish_serves_is_refused(db_session, lo, hi):
    item = await _first_item(db_session)
    item.serves_min, item.serves_max = lo, hi
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize(("lo", "hi"), [(3, 2), (None, 2)])
async def test_bad_size_serves_is_refused(db_session, lo, hi):
    opt = await _first_option(db_session)
    opt.serves_min, opt.serves_max = lo, hi
    with pytest.raises(IntegrityError):
        await db_session.flush()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_serves.py -v`
Expected: FAIL. Postgres rejects `serves_min` (no such column) or the model has no such attribute.

- [ ] **Step 3: Write the migration**

`services/api/alembic/versions/0023_serves.py`:

```python
"""Serving size per dish and per size (voice waiter).

Revision ID: 0023_serves
Revises: 0022_label_translations
Create Date: 2026-12-07 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0023_serves"
down_revision: str | None = "0022_label_translations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Both null = unknown; a max needs a min and is never below it.
RULE = (
    "(serves_min IS NULL AND serves_max IS NULL) OR "
    "(serves_min >= 1 AND (serves_max IS NULL OR serves_max >= serves_min))"
)
CONSTRAINTS = {"menu_item": "chk_menu_item_serves", "menu_item_option": "chk_menu_item_option_serves"}


def upgrade() -> None:
    for table, name in CONSTRAINTS.items():
        op.add_column(table, sa.Column("serves_min", sa.Integer(), nullable=True))
        op.add_column(table, sa.Column("serves_max", sa.Integer(), nullable=True))
        op.create_check_constraint(name, table, RULE)


def downgrade() -> None:
    for table, name in CONSTRAINTS.items():
        op.drop_constraint(name, table, type_="check")
        op.drop_column(table, "serves_max")
        op.drop_column(table, "serves_min")
```

- [ ] **Step 4: Add the columns to the models**

In `services/api/src/models/menu.py`, add a module-level constant after the imports:

```python
# Both null = unknown; a max needs a min and is never below it (migration 0023).
SERVES_RULE = (
    "(serves_min IS NULL AND serves_max IS NULL) OR "
    "(serves_min >= 1 AND (serves_max IS NULL OR serves_max >= serves_min))"
)
```

In `MenuItem.__table_args__`, add after the `chk_menu_item_price_positive` entry:

```python
        CheckConstraint(SERVES_RULE, name="chk_menu_item_serves"),
```

In `MenuItem`, after the `featured` column:

```python
    # How many people the dish feeds; a size's own figure overrides it.
    serves_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    serves_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
```

In `MenuItemOption.__table_args__`, after `chk_menu_item_options_cost`:

```python
        CheckConstraint(SERVES_RULE, name="chk_menu_item_option_serves"),
```

In `MenuItemOption`, after `unit_cost`:

```python
    serves_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    serves_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_serves.py tests/test_schema_constraints.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add services/api/alembic/versions/0023_serves.py services/api/src/models/menu.py services/api/tests/test_serves.py
git commit -m "feat(menu): serving size per dish and per size, max never below min"
```

---

### Task 2: Seed serving sizes for the four venues

**Files:**
- Modify: `data/seed/angeethi_house.json`, `data/seed/kehwa_and_crumb.json`, `data/seed/tikka_town.json`, `data/seed/noor_and_zaatar.json`
- Modify: `scripts/seed.py` (MenuItem create near line 330, update near line 362, option update/create near line 410)
- Test: `services/api/tests/test_seed_serves.py`

- [ ] **Step 1: Write the failing test**

```python
"""Every orderable dish in the four seeds says how many it serves (voice waiter spec)."""

import copy
import uuid

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from src.models.menu import MenuItem
from src.models.restaurant import Restaurant
from src.services.simulator import SEED_ITEM_NAMESPACE

SEEDS = {
    "angeethi-house": "data/seed/angeethi_house.json",
    "kehwa-and-crumb": "data/seed/kehwa_and_crumb.json",
    "tikka-town": "data/seed/tikka_town.json",
    "noor-and-zaatar": "data/seed/noor_and_zaatar.json",
}


async def _items(db_session, slug):
    await seed_data(load_seed_data(SEEDS[slug]), db_session, rotate_qr=False)
    r = (await db_session.execute(select(Restaurant).where(Restaurant.slug == slug))).scalar_one()
    return (
        (
            await db_session.execute(
                select(MenuItem)
                .options(selectinload(MenuItem.options), selectinload(MenuItem.translations))
                .where(MenuItem.restaurant_id == r.id)
                .execution_options(populate_existing=True)
            )
        )
        .scalars()
        .all()
    )


@pytest.mark.parametrize("slug", list(SEEDS))
async def test_every_dish_or_every_size_has_a_figure(db_session, slug):
    for item in await _items(db_session, slug):
        if item.options:
            assert all(o.serves_min for o in item.options), item.id
        else:
            assert item.serves_min, item.id


async def test_karahi_sizes(db_session):
    items = await _items(db_session, "angeethi-house")
    karahi = next(i for i in items if any(t.name == "Chicken Karahi" for t in i.translations))
    assert [(o.serves_min, o.serves_max) for o in karahi.options] == [(2, None), (3, 4)]
    assert (karahi.serves_min, karahi.serves_max) == (None, None)


async def test_seed_clears_a_dropped_figure(db_session):
    data = load_seed_data(SEEDS["tikka-town"])
    await seed_data(copy.deepcopy(data), db_session, rotate_qr=False)
    first = data["items"][0]  # lamb_chops: no sizes, so it carries a dish-level figure
    first.pop("serves_min")
    first.pop("serves_max", None)
    await seed_data(data, db_session, rotate_qr=False)
    item_id = uuid.uuid5(SEED_ITEM_NAMESPACE, f"tikka-town:{first['key']}")
    got = (
        await db_session.execute(
            select(MenuItem.serves_min)
            .where(MenuItem.id == item_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    assert got is None
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_seed_serves.py -v`
Expected: FAIL. `serves_min` is None everywhere, and the clear test raises `KeyError: 'serves_min'`.

- [ ] **Step 3: Write the figures into the seed files**

The JSON files round-trip exactly through `json.dumps(d, indent=2, ensure_ascii=False) + "\n"`; this was checked.

Save the one-off script below outside the repo, at `C:\Users\MSI\AppData\Local\Temp\claude\40d98564cdfceced\86ee627c-fe96-4a2b-9cc8-83ecfe596f19\scratchpad\set_serves.py`:

```python
"""One-off: write serves_min/serves_max into the four seed files. Not committed."""

import json

ONE = (1, None)
# Per venue: dish key -> (min, max) for an unsized dish, or a list per size in file order.
# Any dish not listed serves ONE; a sized dish not listed serves ONE per size.
FIGURES = {
    "angeethi_house": {
        "malai_boti": [(1, None), (2, None)],
        "chicken_karahi": [(2, None), (3, 4)],
        "mutton_karahi": [(2, None), (3, 4)],
        "chicken_white_karahi": [(2, None), (3, 4)],
        "boneless_chicken_handi": [(1, 2), (3, 4)],
        "makhni_handi": [(1, 2), (3, 4)],
        "daal_mash": (1, 2),
        "mix_sabzi": (1, 2),
        "palak_paneer": (1, 2),
        "chicken_biryani": [(1, None), (2, None)],
        "mutton_pulao": [(1, None), (2, None)],
        "raita": (2, None),
        "fresh_salad": (2, None),
        "soft_drink": [(1, None), (4, None)],
        "mineral_water": [(1, None), (2, 3)],
    },
    "kehwa_and_crumb": {},
    "tikka_town": {
        "tarka_dal": (1, 2),
        "chips_and_curry_sauce": (1, 2),
        "cheesy_chips_masala": (1, 2),
        "bombay_potatoes": (2, None),
        "samosa_chaat": (1, 2),
        "pilau_rice": (1, 2),
    },
    "noor_and_zaatar": {
        "thareed": (2, None),
        "luqaimat": (2, 3),
        "hummus": (2, 3),
        "moutabal": (2, 3),
        "muhammara": (2, 3),
        "tabbouleh": (2, None),
        "fattoush": (2, None),
        "falafel": (2, None),
        "mixed_grill": (2, None),
        "khubz": (2, None),
    },
}


def put(obj: dict, fig: tuple[int, int | None]) -> None:
    obj["serves_min"] = fig[0]
    if fig[1] is not None:
        obj["serves_max"] = fig[1]
    else:
        obj.pop("serves_max", None)


for venue, figures in FIGURES.items():
    path = f"data/seed/{venue}.json"
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    for item in data["items"]:
        fig = figures.get(item["key"], ONE)
        options = item.get("options", [])
        if options:
            item.pop("serves_min", None)
            item.pop("serves_max", None)
            per_size = fig if isinstance(fig, list) else [ONE] * len(options)
            assert len(per_size) == len(options), (venue, item["key"])
            for opt, f in zip(options, per_size, strict=True):
                put(opt, f)
        else:
            assert not isinstance(fig, list), (venue, item["key"])
            put(item, fig)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
```

Run it from the repo root:

```bash
python -I "C:/Users/MSI/AppData/Local/Temp/claude/40d98564cdfceced/86ee627c-fe96-4a2b-9cc8-83ecfe596f19/scratchpad/set_serves.py"
```

Then run `git diff --stat data/seed`. Expected: only the four seed files change, and the diff adds only `serves_min`/`serves_max` lines.

- [ ] **Step 4: Make the seed write the figures**

In `scripts/seed.py`, in the `MenuItem(...)` constructor on the create path, add after `image_url=item_data.get("image_url"),`:

```python
                serves_min=item_data.get("serves_min"),
                serves_max=item_data.get("serves_max"),
```

On the update path, after `target_item.image_url = item_data.get("image_url")`:

```python
            target_item.serves_min = item_data.get("serves_min")
            target_item.serves_max = item_data.get("serves_max")
```

In the options loop, in the update branch, after `opt.translations = opt_data.get("translations", {})`:

```python
                opt.serves_min = opt_data.get("serves_min")
                opt.serves_max = opt_data.get("serves_max")
```

In the options loop, in the create branch, inside `MenuItemOption(...)` after `translations=...`:

```python
                        serves_min=opt_data.get("serves_min"),
                        serves_max=opt_data.get("serves_max"),
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_seed_serves.py tests/test_seed.py tests/test_seed_new_venues.py tests/test_seed_image_url.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add data/seed/angeethi_house.json data/seed/kehwa_and_crumb.json data/seed/tikka_town.json data/seed/noor_and_zaatar.json scripts/seed.py services/api/tests/test_seed_serves.py
git commit -m "feat(seed): serving sizes for every dish and size at the four venues"
```

---

### Task 3: Owners edit serving sizes through the dish PATCH

**Files:**
- Modify: `services/api/src/schemas/owner.py` (`OwnerMenuItemResponse` line 105, `PatchMenuItemRequest` line 130)
- Modify: `services/api/src/routers/owner.py` (`_build_owner_item_response` line 69; every `select(MenuItem)` with `selectinload(MenuItem.translations)`; the `patch_menu_item` body)
- Modify: `services/api/src/services/menu_ingest.py` (query near line 130)
- Test: `services/api/tests/test_owner_serves.py`

- [ ] **Step 1: Write the failing test**

```python
"""Owners set how many a dish or a size serves; other venues' staff get 404 (voice waiter spec)."""

import uuid
from decimal import Decimal

import pytest_asyncio
from sqlalchemy import select
from tests.helpers import as_member

from src.models.menu import MenuItem, MenuItemOption
from src.models.restaurant import Restaurant


def _venue() -> Restaurant:
    return Restaurant(
        name="Serves Venue",
        slug=f"srv-{uuid.uuid4().hex[:8]}",
        currency="PKR",
        timezone="Asia/Karachi",
        languages=["en"],
        default_language="en",
    )


def _dish(restaurant_id) -> MenuItem:
    return MenuItem(
        restaurant_id=restaurant_id,
        category="mains",
        price=Decimal("900.00"),
        unit_cost=Decimal("300.00"),
        ingredients=[],
        allergens=[],
        allergen_verified=True,
        dietary_verified=True,
        sort_order=1,
    )


def _size(item_id, label, price, position) -> MenuItemOption:
    return MenuItemOption(
        menu_item_id=item_id,
        label=label,
        price=Decimal(price),
        unit_cost=Decimal("300"),
        sort_order=position,
    )


@pytest_asyncio.fixture
async def venue(client, db_session):
    r = _venue()
    db_session.add(r)
    await db_session.flush()
    plain, sized = _dish(r.id), _dish(r.id)
    db_session.add_all([plain, sized])
    await db_session.flush()
    half, full = _size(sized.id, "Half", "900", 0), _size(sized.id, "Full", "1700", 1)
    db_session.add_all([half, full])
    await db_session.flush()
    await as_member(client, db_session, r.id, "owner")
    return r, plain, sized, half, full


def _url(r, item):
    return f"/api/restaurants/{r.slug}/menu-items/{item.id}"


async def test_owner_sets_and_clears_dish_serves(client, venue):
    r, plain, *_ = venue
    resp = await client.patch(_url(r, plain), json={"serves_min": 3, "serves_max": 4})
    assert resp.status_code == 200, resp.text
    assert (resp.json()["serves_min"], resp.json()["serves_max"]) == (3, 4)
    resp = await client.patch(_url(r, plain), json={"serves_min": None, "serves_max": None})
    assert (resp.json()["serves_min"], resp.json()["serves_max"]) == (None, None)


async def test_other_fields_leave_serves_alone(client, venue):
    r, plain, *_ = venue
    await client.patch(_url(r, plain), json={"serves_min": 2})
    resp = await client.patch(_url(r, plain), json={"available": False})
    assert resp.json()["serves_min"] == 2


async def test_owner_sets_size_serves_and_sees_sizes(client, venue):
    r, _, sized, half, full = venue
    body = {
        "sizes": [
            {"id": str(half.id), "serves_min": 1, "serves_max": 2},
            {"id": str(full.id), "serves_min": 3, "serves_max": 4},
        ]
    }
    resp = await client.patch(_url(r, sized), json=body)
    assert resp.status_code == 200, resp.text
    got = [(s["label"], s["serves_min"], s["serves_max"]) for s in resp.json()["sizes"]]
    assert got == [("Half", 1, 2), ("Full", 3, 4)]
    listed = (await client.get(f"/api/restaurants/{r.slug}/menu-items")).json()
    assert any(i["sizes"] for i in listed)


async def test_bad_figures_are_422(client, venue):
    r, plain, sized, half, _ = venue
    for body in ({"serves_min": 4, "serves_max": 3}, {"serves_max": 3}, {"serves_min": 0}):
        assert (await client.patch(_url(r, plain), json=body)).status_code == 422, body
    bad = {"sizes": [{"id": str(half.id), "serves_min": 5, "serves_max": 2}]}
    assert (await client.patch(_url(r, sized), json=bad)).status_code == 422


async def test_size_of_another_dish_is_404(client, venue):
    r, plain, _, half, _ = venue
    body = {"sizes": [{"id": str(half.id), "serves_min": 1}]}
    assert (await client.patch(_url(r, plain), json=body)).status_code == 404


async def test_non_member_gets_404(client, db_session, venue):
    r, plain, *_ = venue
    other = _venue()
    db_session.add(other)
    await db_session.flush()
    await as_member(client, db_session, other.id, "owner")  # now signed in as the other owner
    resp = await client.patch(_url(r, plain), json={"serves_min": 2})
    assert resp.status_code == 404
    got = await db_session.scalar(select(MenuItem.serves_min).where(MenuItem.id == plain.id))
    assert got is None
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_owner_serves.py -v`
Expected: FAIL. The response has no `serves_min` key (KeyError), and bad bodies return 200 instead of 422.

- [ ] **Step 3: Extend the owner schemas**

In `services/api/src/schemas/owner.py`, make sure `model_validator` and `Field` are imported from `pydantic`. Add the following above `OwnerMenuItemResponse`:

```python
def _check_serves(lo: int | None, hi: int | None) -> None:
    if hi is not None and (lo is None or hi < lo):
        raise ValueError("serves_max needs serves_min and must not be below it")


class OwnerSize(BaseModel):
    id: uuid.UUID
    label: str
    price: Decimal
    serves_min: int | None = None
    serves_max: int | None = None

    model_config = ConfigDict(from_attributes=True)


class SizeServes(BaseModel):
    id: uuid.UUID
    serves_min: int | None = Field(default=None, ge=1, le=50)
    serves_max: int | None = Field(default=None, ge=1, le=50)

    @model_validator(mode="after")
    def _serves_ok(self) -> "SizeServes":
        _check_serves(self.serves_min, self.serves_max)
        return self
```

In `OwnerMenuItemResponse`, add after `image_url`:

```python
    serves_min: int | None = None
    serves_max: int | None = None
    sizes: list[OwnerSize] = []
```

In `PatchMenuItemRequest`, add after `is_pay_forward`:

```python
    # Serving size: sent fields are saved as given (null clears); absent fields are kept.
    serves_min: int | None = Field(default=None, ge=1, le=50)
    serves_max: int | None = Field(default=None, ge=1, le=50)
    sizes: list[SizeServes] | None = None

    @model_validator(mode="after")
    def _serves_ok(self) -> "PatchMenuItemRequest":
        if {"serves_min", "serves_max"} & self.model_fields_set:
            _check_serves(self.serves_min, self.serves_max)
        return self
```

- [ ] **Step 4: Return and save serves in the router**

In `services/api/src/routers/owner.py`:

1. Add `OwnerSize` to the `src.schemas.owner` import. In `_build_owner_item_response`, add after `image_url=item.image_url,`:

```python
        serves_min=item.serves_min,
        serves_max=item.serves_max,
        sizes=[OwnerSize.model_validate(o) for o in item.options],
```

2. Every MenuItem query whose result reaches `_build_owner_item_response` must also load sizes. List them with `grep -n "selectinload(MenuItem.translations)" services/api/src/routers/owner.py`: the list query, the patch pre-fetch, the patch re-fetch, and the verify route's queries. Next to each `selectinload(MenuItem.translations),`, add `selectinload(MenuItem.options),`. Make the same change in `services/api/src/services/menu_ingest.py` near line 130, because its items reach the ingest response.

3. In `patch_menu_item`, add before the existing `await db.commit()`:

```python
    if {"serves_min", "serves_max"} & payload.model_fields_set:
        item.serves_min = payload.serves_min
        item.serves_max = payload.serves_max
    if payload.sizes:
        by_id = {o.id: o for o in item.options}
        for s in payload.sizes:
            size = by_id.get(s.id)
            if size is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Size not found")
            size.serves_min, size.serves_max = s.serves_min, s.serves_max
```

`item.options` is loaded because the pre-fetch now uses `selectinload(MenuItem.options)`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_owner_serves.py tests/test_choices_owner.py tests/test_pay_forward.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add services/api/src/schemas/owner.py services/api/src/routers/owner.py services/api/src/services/menu_ingest.py services/api/tests/test_owner_serves.py
git commit -m "feat(owner): owners set how many a dish or each size serves"
```

---

### Task 4: Owner menu screen, Serves editor

**Files:**
- Create: `apps/owner-web/src/components/ServesEditor.tsx`
- Test: `apps/owner-web/src/components/ServesEditor.test.tsx`
- Modify: `apps/owner-web/src/app/(dashboard)/menu/page.tsx`, `apps/owner-web/src/app/(dashboard)/menu/page.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ServesEditor } from "./ServesEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sent = (fetchMock: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return { url, body: JSON.parse(String(init.body)) };
};

describe("ServesEditor", () => {
  it("saves the dish figure, empty max as null", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const onSaved = vi.fn();
    render(<ServesEditor slug="v" itemId="d1" servesMin={null} servesMax={null} sizes={[]} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Dish serves from"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save serves" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent(fetchMock)).toEqual({
      url: "/api/restaurants/v/menu-items/d1",
      body: { serves_min: 2, serves_max: null },
    });
  });

  it("saves one figure per size", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const sizes = [
      { id: "s1", label: "Half", price: "900", serves_min: 1, serves_max: 2 },
      { id: "s2", label: "Full", price: "1700", serves_min: null, serves_max: null },
    ];
    render(<ServesEditor slug="v" itemId="d1" servesMin={null} servesMax={null} sizes={sizes} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("Full serves from"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Full serves up to"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save serves" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent(fetchMock).body).toEqual({
      sizes: [
        { id: "s1", serves_min: 1, serves_max: 2 },
        { id: "s2", serves_min: 3, serves_max: 4 },
      ],
    });
  });

  it("explains a refused figure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 422 })));
    render(<ServesEditor slug="v" itemId="d1" servesMin={4} servesMax={3} sizes={[]} onSaved={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Save serves" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/at least the first/));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter owner-web exec vitest run src/components/ServesEditor.test.tsx`
Expected: FAIL. Vitest can't resolve the import `./ServesEditor`.

- [ ] **Step 3: Write the component**

`apps/owner-web/src/components/ServesEditor.tsx`:

```tsx
"use client";

import React, { useState } from "react";

export interface OwnerSize {
  id: string;
  label: string;
  price: string | number;
  serves_min: number | null;
  serves_max: number | null;
}

interface ServesEditorProps {
  slug: string;
  itemId: string;
  servesMin: number | null;
  servesMax: number | null;
  sizes: OwnerSize[];
  onSaved: () => void;
}

interface Row {
  key: string;
  label: string;
  min: string;
  max: string;
}

const text = (n: number | null) => (n == null ? "" : String(n));
const num = (s: string) => (s.trim() === "" ? null : Number(s));

/** How many a dish feeds: one row for an unsized dish, one per size otherwise. */
export function ServesEditor({ slug, itemId, servesMin, servesMax, sizes, onSaved }: ServesEditorProps) {
  const [rows, setRows] = useState<Row[]>(() =>
    sizes.length
      ? sizes.map((s) => ({ key: s.id, label: s.label, min: text(s.serves_min), max: text(s.serves_max) }))
      : [{ key: "dish", label: "Dish", min: text(servesMin), max: text(servesMax) }],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (i: number, field: "min" | "max", value: string) =>
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, [field]: value } : r)));

  const save = async () => {
    const body = sizes.length
      ? { sizes: rows.map((r) => ({ id: r.key, serves_min: num(r.min), serves_max: num(r.max) })) }
      : { serves_min: num(rows[0].min), serves_max: num(rows[0].max) };
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(
          res.status === 422
            ? "Serves: the first number must be 1 or more; the second must be empty or at least the first."
            : `Could not save serves (${res.status})`,
        );
      }
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const input = "w-16 rounded-lg border border-line bg-paper px-2 py-1 text-xs";
  return (
    <div className="space-y-2 pt-2">
      {rows.map((r, i) => (
        <div key={r.key} className="flex items-center gap-2 text-xs">
          <span className="w-24 truncate font-semibold text-ink">{r.label}</span>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={`${r.label} serves from`}
            value={r.min}
            onChange={(e) => edit(i, "min", e.target.value)}
            className={input}
          />
          <span className="text-ink-muted">to</span>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={`${r.label} serves up to`}
            value={r.max}
            onChange={(e) => edit(i, "max", e.target.value)}
            className={input}
          />
        </div>
      ))}
      {error && (
        <p role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      )}
      <button type="button" onClick={save} disabled={busy} className="btn-ghost !min-h-[44px] !py-1.5 !px-3 text-xs">
        Save serves
      </button>
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter owner-web exec vitest run src/components/ServesEditor.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Put it on the menu page**

In `apps/owner-web/src/app/(dashboard)/menu/page.tsx`:
- Add `import { ServesEditor, type OwnerSize } from "../../../components/ServesEditor";`.
- Add to `OwnerMenuItem`: `serves_min: number | null; serves_max: number | null; sizes: OwnerSize[];`.
- Directly before the existing `{!item.is_pay_forward && slug && (` Choices block, add:

```tsx
            {slug && (
              <details className="px-5 pb-2">
                <summary className="cursor-pointer text-sm font-semibold text-ink">Serves</summary>
                <ServesEditor
                  slug={slug}
                  itemId={item.id}
                  servesMin={item.serves_min}
                  servesMax={item.serves_max}
                  sizes={item.sizes}
                  onSaved={loadMenuItems}
                />
              </details>
            )}
```

In `apps/owner-web/src/app/(dashboard)/menu/page.test.tsx`, add `serves_min: null, serves_max: null, sizes: [],` to the object returned by `item(...)`.

- [ ] **Step 6: Run the owner tests**

Run: `pnpm --filter owner-web exec vitest run`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/owner-web/src/components/ServesEditor.tsx apps/owner-web/src/components/ServesEditor.test.tsx "apps/owner-web/src/app/(dashboard)/menu/page.tsx" "apps/owner-web/src/app/(dashboard)/menu/page.test.tsx"
git commit -m "feat(owner-web): Serves field per dish and per size on the menu screen"
```

---

### Task 5: Waiter texts and keyword checks (server)

**Files:**
- Create: `services/api/src/services/waiter_text.py`
- Test: `services/api/tests/test_waiter_text.py`

- [ ] **Step 1: Write the failing test**

```python
"""Fixed waiter texts, allergen names and the question keyword checks (voice waiter spec)."""

import re

import pytest

from src.services.waiter_text import (
    ALLERGEN_NAMES,
    TEXT,
    allergen_list,
    is_allergy_question,
    is_best_question,
)

EU14 = {
    "gluten", "milk", "eggs", "fish", "crustaceans", "molluscs", "tree_nuts", "peanuts",
    "soy", "celery", "mustard", "sesame", "sulphites", "lupin",
}


@pytest.mark.parametrize(
    "q",
    [
        "Is the karahi safe for a nut allergy?",
        "does it have gluten",
        "I'm allergic to sesame",
        "کیا اس میں مونگ پھلی ہے؟",
        "مجھے الرجی ہے",
        "هل يحتوي على مكسرات؟",
        "عندي حساسية",
    ],
)
def test_allergy_questions(q):
    assert is_allergy_question(q)


@pytest.mark.parametrize(
    "q",
    [
        "What's your best dish?",
        "how many people does the karahi feed",
        "ready in a minute?",
        "کتنے لوگوں کے لیے کافی ہے؟",
        "ما هو أفضل طبق؟",
    ],
)
def test_not_allergy_questions(q):
    assert not is_allergy_question(q)


@pytest.mark.parametrize(
    "q",
    [
        "What's your best dish?",
        "what do you recommend",
        "most popular?",
        "سب سے بہترین ڈش کون سی ہے؟",
        "ما هو أفضل طبق؟",
        "بماذا تنصح؟",
    ],
)
def test_best_questions(q):
    assert is_best_question(q)


def test_every_language_has_every_text_and_placeholder():
    assert set(TEXT) == {"en", "ur", "ar"}
    for lang, texts in TEXT.items():
        assert set(texts) == set(TEXT["en"]), lang
        for key, value in TEXT["en"].items():
            for hole in re.findall(r"\{\w+\}", value):
                assert hole in texts[key], (lang, key, hole)


def test_arabic_never_says_invoice():
    assert all("فاتورة" not in v for v in TEXT["ar"].values())


def test_allergen_names_cover_the_eu14():
    for lang in ("en", "ur", "ar"):
        assert set(ALLERGEN_NAMES[lang]) == EU14


def test_allergen_list_is_in_the_language():
    assert allergen_list(["gluten", "milk"], "en") == "Gluten, Milk"
    assert allergen_list(["gluten", "milk"], "ar") == "الغلوتين، الحليب"
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_text.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'src.services.waiter_text'`.

- [ ] **Step 3: Write the module**

`services/api/src/services/waiter_text.py`:

```python
"""The waiter's fixed sentences and the keyword checks that route a question to code.

Urdu and Arabic texts are draft translations, like the guest dictionaries. Allergen names
match apps/guest-web/src/i18n/{en,ur,ar}.ts.
"""

from __future__ import annotations

import re

TEXT: dict[str, dict[str, str]] = {
    "en": {
        "allergy_named": "I can't confirm a dish is safe for an allergy. {dish} lists: "
        "{allergens}. Please check with staff.",
        "allergy_none_listed": "I can't confirm a dish is safe for an allergy. {dish} lists no "
        "allergens, but please check with staff.",
        "allergy_plain": "I can't confirm a dish is safe for an allergy. Please check with staff.",
        "unavailable": "Your waiter can't answer that right now — please ask a member of staff.",
        "signature": "The kitchen's signature: {dishes}.",
        "most_ordered": "Guests order these most: {dishes}.",
        "serves": "serves {n}",
    },
    # draft translation
    "ur": {
        "allergy_named": "میں کسی ڈش کے الرجی کے لیے محفوظ ہونے کی تصدیق نہیں کر سکتا۔ {dish} میں "
        "یہ درج ہیں: {allergens}۔ براہِ کرم عملے سے تصدیق کریں۔",
        "allergy_none_listed": "میں کسی ڈش کے الرجی کے لیے محفوظ ہونے کی تصدیق نہیں کر سکتا۔ "
        "{dish} میں کوئی الرجن درج نہیں، پھر بھی براہِ کرم عملے سے تصدیق کریں۔",
        "allergy_plain": "میں کسی ڈش کے الرجی کے لیے محفوظ ہونے کی تصدیق نہیں کر سکتا۔ "
        "براہِ کرم عملے سے تصدیق کریں۔",
        "unavailable": "آپ کا ویٹر ابھی اس کا جواب نہیں دے سکتا — براہِ کرم عملے کے کسی رکن "
        "سے پوچھیں۔",
        "signature": "باورچی خانے کی خاص ڈشیں: {dishes}۔",
        "most_ordered": "مہمان سب سے زیادہ یہ منگواتے ہیں: {dishes}۔",
        "serves": "{n} افراد کے لیے",
    },
    # draft translation
    "ar": {
        "allergy_named": "لا أستطيع تأكيد أن طبقًا آمن لمن لديه حساسية. {dish} يحتوي على: "
        "{allergens}. يُرجى التأكد من الموظفين.",
        "allergy_none_listed": "لا أستطيع تأكيد أن طبقًا آمن لمن لديه حساسية. لا توجد مسببات "
        "حساسية مُدرجة لـ{dish}، لكن يُرجى التأكد من الموظفين.",
        "allergy_plain": "لا أستطيع تأكيد أن طبقًا آمن لمن لديه حساسية. يُرجى التأكد من الموظفين.",
        "unavailable": "لا يستطيع النادل الإجابة عن ذلك الآن — يُرجى سؤال أحد الموظفين.",
        "signature": "أطباق المطبخ المميزة: {dishes}.",
        "most_ordered": "الأكثر طلبًا لدى ضيوفنا: {dishes}.",
        "serves": "يكفي {n}",
    },
}

ALLERGEN_NAMES: dict[str, dict[str, str]] = {
    "en": {
        "gluten": "Gluten", "milk": "Milk", "eggs": "Eggs", "fish": "Fish",
        "crustaceans": "Crustaceans", "molluscs": "Molluscs", "tree_nuts": "Tree Nuts",
        "peanuts": "Peanuts", "soy": "Soy", "celery": "Celery", "mustard": "Mustard",
        "sesame": "Sesame", "sulphites": "Sulphites", "lupin": "Lupin",
    },
    "ur": {
        "gluten": "گلوٹن", "milk": "دودھ", "eggs": "انڈے", "fish": "مچھلی",
        "crustaceans": "جھینگا، کیکڑا اور دیگر خول دار جانور",
        "molluscs": "سیپی، گھونگا، اسکوئڈ وغیرہ",
        "tree_nuts": "گری دار میوے (بادام، اخروٹ، کاجو وغیرہ)", "peanuts": "مونگ پھلی",
        "soy": "سویا", "celery": "سیلری (اجمود)", "mustard": "سرسوں", "sesame": "تل",
        "sulphites": "سلفائٹس", "lupin": "لیوپن",
    },
    "ar": {
        "gluten": "الغلوتين", "milk": "الحليب", "eggs": "البيض", "fish": "السمك",
        "crustaceans": "القشريات (روبيان، سلطعون، كركند)",
        "molluscs": "الرخويات (محار، حبار، بلح البحر)",
        "tree_nuts": "المكسرات (لوز، جوز، كاجو وغيرها)", "peanuts": "الفول السوداني",
        "soy": "الصويا", "celery": "الكرفس", "mustard": "الخردل", "sesame": "السمسم",
        "sulphites": "الكبريتيت", "lupin": "الترمس",
    },
}

SEPARATOR = {"en": ", ", "ur": "، ", "ar": "، "}

# Deliberately broad: a false match only means the guest gets the safe, fixed answer.
_ALLERGY_EN = re.compile(
    r"\b(allerg\w*|intoleran\w*|safe|nuts?|peanuts?|gluten|coeliac|celiac|dairy|lactose|"
    r"shellfish|sesame|soy)\b",
    re.IGNORECASE,
)
_ALLERGY_WORDS = (
    "الرجی", "الرجک", "میوے", "مونگ پھلی", "گلوٹن", "محفوظ",
    "حساسية", "مكسرات", "فول سوداني", "غلوتين", "جلوتين", "لاكتوز", "آمن", "سمسم",
)
_BEST_EN = re.compile(
    r"\b(best|recommend\w*|popular|signature|special\w*|favou?rite)\b", re.IGNORECASE
)
_BEST_WORDS = ("بہترین", "مشہور", "خاص", "سفارش", "أفضل", "أشهر", "تنصح", "توصي", "مميز")


def is_allergy_question(text: str) -> bool:
    return bool(_ALLERGY_EN.search(text)) or any(w in text for w in _ALLERGY_WORDS)


def is_best_question(text: str) -> bool:
    return bool(_BEST_EN.search(text)) or any(w in text for w in _BEST_WORDS)


def say(language: str, key: str, **values: str) -> str:
    return TEXT.get(language, TEXT["en"])[key].format(**values)


def separator(language: str) -> str:
    return SEPARATOR.get(language, ", ")


def allergen_list(codes: list[str], language: str) -> str:
    names = ALLERGEN_NAMES.get(language, ALLERGEN_NAMES["en"])
    return separator(language).join(names.get(c, c) for c in codes)
```

If `ruff format --check` reflows the dict literals, run `uv run --project services/api ruff format services/api/src/services/waiter_text.py`. Formatting does not change behaviour.

- [ ] **Step 4: Run the test to verify it passes**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_text.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/api/src/services/waiter_text.py services/api/tests/test_waiter_text.py
git commit -m "feat(waiter): fixed replies in en/ur/ar and allergy/best keyword checks"
```

---

### Task 6: Waiter facts and best sellers

**Files:**
- Modify: `services/api/src/services/guest_chat.py` (replace `_build_menu_context` with `waiter_facts`; add `serves_text` and `most_ordered_ids`)
- Delete: `services/api/tests/test_guest_chat_menu.py`
- Test: `services/api/tests/test_waiter_facts.py`

- [ ] **Step 1: Write the failing test**

`services/api/tests/test_waiter_facts.py`. The first three tests carry over the behaviours of the deleted `test_guest_chat_menu.py`.

```python
"""What the waiter may know: orderable dishes of one venue, money in its currency (spec)."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from tests.test_choices_rules import choice, dish, group

from src.models.menu import MenuItem, MenuItemOption, MenuTranslation
from src.models.order import Order, OrderItem
from src.models.restaurant import Restaurant
from src.models.session import GuestSession
from src.services.guest_chat import most_ordered_ids, serves_text, waiter_facts


def _named(name, *groups, price="3.00"):
    item = dish(*groups)
    item.id = uuid.uuid4()
    item.price = Decimal(price)
    item.available = True
    item.featured = False
    item.is_vegetarian = item.is_vegan = item.is_gluten_free = False
    item.dietary_verified = True
    item.serves_min = item.serves_max = None
    item.options = []
    item.translations = [MenuTranslation(language="en", name=name)]
    return item


def _facts(items, currency="GBP", language="en", most=()):
    return waiter_facts(
        items,
        language=language,
        default_language="en",
        currency=currency,
        most_ordered=set(most),
    )


def test_skips_a_dish_whose_required_choices_are_sold_out():
    ok = _named("Tea", group("Spice", "pick", 1, 1, choice("Mild")))
    gone = _named("Soup", group("Spice", "pick", 1, 1, choice("Mild", available=False)))
    assert [f["name"] for f in _facts([ok, gone])] == ["Tea"]


def test_says_which_allergens_the_available_choices_may_add():
    milk = choice("Milk", allergens=["milk", "gluten"])
    gone = choice("Nuts", allergens=["nuts"], available=False)
    tea = _named("Tea", group("Extras", "add", 0, 2, milk, gone, choice("Plain")))
    tea.allergens = ["gluten"]
    f = _facts([tea])[0]
    assert f["allergens"] == ["gluten"]
    assert f["choices_may_add"] == ["milk"]


def test_no_choice_allergens_gives_an_empty_list():
    tea = _named("Tea", group("Extras", "add", 0, 1, choice("Plain")))
    assert _facts([tea])[0]["choices_may_add"] == []


def test_money_is_in_the_venue_currency_never_euro():
    karahi = _named("Karahi", price="2100.00")
    assert _facts([karahi], currency="PKR")[0]["price"] == "Rs 2,100"
    assert _facts([karahi], currency="AED")[0]["price"] == "AED 2,100.00"
    assert "€" not in str(_facts([karahi], currency="PKR"))


def test_size_serves_overrides_the_dish():
    karahi = _named("Karahi")
    karahi.serves_min = 2
    half = MenuItemOption(label="Half", price=Decimal("1100"), translations={"ur": "آدھا"})
    half.serves_min, half.serves_max = None, None
    full = MenuItemOption(label="Full", price=Decimal("2100"), translations={})
    full.serves_min, full.serves_max = 3, 4
    karahi.options = [half, full]
    f = _facts([karahi], currency="PKR", language="ur")[0]
    assert f["sizes"] == [
        {"label": "آدھا", "price": "Rs 1,100", "serves": "2"},
        {"label": "Full", "price": "Rs 2,100", "serves": "3–4"},
    ]


def test_name_falls_back_to_the_venue_default_language():
    assert _facts([_named("Tea")], language="ar")[0]["name"] == "Tea"


def test_flags():
    a, b = _named("A"), _named("B")
    a.featured = True
    facts = _facts([a, b], most=[b.id])
    assert [(f["signature"], f["most_ordered"]) for f in facts] == [(True, False), (False, True)]


def test_serves_text():
    assert serves_text(None, None) is None
    assert serves_text(2, None) == "2"
    assert serves_text(3, 4) == "3–4"
    assert serves_text(2, 2) == "2"


def _venue(tag) -> Restaurant:
    return Restaurant(
        name=f"Venue {tag}",
        slug=f"{tag}-{uuid.uuid4().hex[:8]}",
        currency="PKR",
        timezone="Asia/Karachi",
        languages=["en"],
        default_language="en",
    )


def _db_dish(restaurant_id, tag) -> MenuItem:
    return MenuItem(
        restaurant_id=restaurant_id,
        category=tag,
        price=Decimal("100"),
        unit_cost=Decimal("40"),
        ingredients=[],
        allergens=[],
        allergen_verified=True,
        dietary_verified=True,
    )


async def _order(db, restaurant_id, lines, placed_at, status="placed"):
    guest = GuestSession(
        restaurant_id=restaurant_id, language="en", expires_at=placed_at + timedelta(hours=2)
    )
    db.add(guest)
    await db.flush()
    order = Order(
        guest_session_id=guest.id,
        restaurant_id=restaurant_id,
        status=status,
        source="simulated",
        total=Decimal("100"),
        idempotency_key=str(uuid.uuid4()),
        payload_hash="x",
        placed_at=placed_at,
    )
    db.add(order)
    await db.flush()
    for item, qty in lines:
        db.add(
            OrderItem(
                order_id=order.id,
                menu_item_id=item.id,
                quantity=qty,
                unit_price=Decimal("100"),
                unit_cost=Decimal("40"),
                item_name="x",
                kitchen_name="x",
                allergens=[],
                allergen_verified=True,
                allergen_status="no_declared_match",
            )
        )
    await db.flush()


async def test_most_ordered_counts_paid_orders_of_the_last_30_days_here(db_session):
    now = datetime.now(UTC)
    here, there = _venue("here"), _venue("there")
    db_session.add_all([here, there])
    await db_session.flush()
    a, b, c = (_db_dish(here.id, n) for n in "abc")
    far = _db_dish(there.id, "far")
    db_session.add_all([a, b, c, far])
    await db_session.flush()
    # Simulated orders without a bill count as paid (same scope as analytics).
    await _order(db_session, here.id, [(a, 2)], now - timedelta(days=1))
    await _order(db_session, here.id, [(b, 5)], now - timedelta(days=2))
    await _order(db_session, here.id, [(c, 9)], now - timedelta(days=31))  # too old
    await _order(db_session, here.id, [(c, 9)], now - timedelta(days=1), status="pending_approval")
    await _order(db_session, there.id, [(far, 50)], now - timedelta(days=1))  # other venue
    assert await most_ordered_ids(db_session, here.id, now) == [b.id, a.id]
```

The `pending_approval` row checks that only `placed`/`bumped` orders count. It avoids `cancelled`, whose void constraints need extra columns.

- [ ] **Step 2: Run the test to verify it fails**

Run: `git rm services/api/tests/test_guest_chat_menu.py`, then `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_facts.py -v`
Expected: FAIL with `ImportError: cannot import name 'most_ordered_ids'`.

- [ ] **Step 3: Implement the facts and the best sellers**

In `services/api/src/services/guest_chat.py`:
- Delete `_build_menu_context`.
- Move `import uuid` out of the `TYPE_CHECKING` block to the top level; it is now used at runtime.
- Add these imports:

```python
from datetime import datetime, timedelta

from sqlalchemy import text

from src.services.analytics import _SCOPE  # the paid-order scope analytics uses
from src.services.brief import fmt_money
```

Then add these functions:

```python
def serves_text(lo: int | None, hi: int | None) -> str | None:
    """'2', '3–4', or None when unknown."""
    if lo is None:
        return None
    return f"{lo}–{hi}" if hi is not None and hi != lo else str(lo)


def waiter_facts(
    items: list[MenuItem],
    *,
    language: str,
    default_language: str,
    currency: str,
    most_ordered: set[uuid.UUID],
) -> list[dict]:
    """Menu data only — never the guest's profile, session or table."""
    facts: list[dict] = []
    for item in items:
        if not item.available or not can_be_ordered(item):
            continue
        by_lang = {t.language: t for t in item.translations}
        t = (
            by_lang.get(language)
            or by_lang.get(default_language)
            or next(iter(by_lang.values()), None)
        )
        dish_serves = serves_text(item.serves_min, item.serves_max)
        facts.append(
            {
                "id": str(item.id),
                "name": t.name if t else "?",
                "description": t.description if t else None,
                "category": item.category,
                "price": fmt_money(currency, item.price),
                "serves": dish_serves,
                "sizes": [
                    {
                        "label": (o.translations or {}).get(language) or o.label,
                        "price": fmt_money(currency, o.price),
                        "serves": serves_text(o.serves_min, o.serves_max) or dish_serves,
                    }
                    for o in item.options
                ],
                "vegetarian": item.is_vegetarian,
                "vegan": item.is_vegan,
                "gluten_free": item.is_gluten_free,
                "dietary_verified": item.dietary_verified,
                "allergens": list(item.allergens),
                # What the dish's available choices could add on top of its own allergens.
                "choices_may_add": list(
                    dict.fromkeys(
                        a
                        for g in item.choice_groups
                        for c in g.choices
                        if c.available
                        for a in c.allergens
                        if a not in item.allergens
                    )
                ),
                "signature": item.featured,
                "most_ordered": item.id in most_ordered,
            }
        )
    return facts


async def most_ordered_ids(
    db: AsyncSession, restaurant_id: uuid.UUID, now: datetime, limit: int = 3
) -> list[uuid.UUID]:
    """Top dishes by quantity in paid orders of the last 30 days; counts never leave here."""
    rows = await db.execute(
        text(
            "SELECT oi.menu_item_id FROM orders o JOIN order_item oi ON oi.order_id = o.id "
            f"WHERE {_SCOPE} GROUP BY oi.menu_item_id "
            "ORDER BY sum(oi.quantity) DESC, oi.menu_item_id LIMIT :n"
        ),
        {"rid": restaurant_id, "start": now - timedelta(days=30), "end": now, "n": limit},
    )
    return [r[0] for r in rows.all()]
```

`handle_guest_chat` still calls `_build_menu_context` until Task 7 rewrites it, so the module breaks if imported through the router. Run only this test file now, and commit Tasks 6 and 7 back to back.

- [ ] **Step 4: Run the test to verify it passes**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_facts.py -v`
Expected: PASS.

If importing `src.services.guest_chat` fails on the missing `_build_menu_context`, Python only notices when the old function body runs. The import itself still succeeds, so this test file is unaffected.

- [ ] **Step 5: Commit**

```bash
git add services/api/src/services/guest_chat.py services/api/tests/test_waiter_facts.py
git commit -m "feat(waiter): menu facts in the venue's currency and 30-day best sellers

test_guest_chat_menu.py is replaced by test_waiter_facts.py: the text context it tested is
gone; its three behaviours (orderable dishes only, allergens choices may add, empty note)
are kept as tests of the new facts list."
```

---

### Task 7: The waiter route

**Files:**
- Modify: `services/api/src/schemas/guest.py` (chat schemas, lines 155–175)
- Modify: `services/api/src/services/guest_chat.py` (rewrite `handle_guest_chat`)
- Modify: `services/api/src/routers/guest.py` (`guest_chat`, lines 447–485)
- Test: `services/api/tests/test_waiter_route.py`

- [ ] **Step 1: Write the failing test**

```python
"""The waiter route: facts in, checked answer out; the model never has the last word (spec)."""

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select

from src.auth import GUEST_COOKIE_NAME, sign_value
from src.main import app
from src.models.dining_table import DiningTable
from src.models.restaurant import Restaurant
from src.models.session import GuestSession
from src.services import guest_chat

TIKKA = ("data/seed/tikka_town.json", "tikka-town")
NOOR = ("data/seed/noor_and_zaatar.json", "noor-and-zaatar")
ANGEETHI = ("data/seed/angeethi_house.json", "angeethi-house")
METRICS = {"model": "fake", "tokens_in": 0, "tokens_out": 0, "latency_ms": 0}


class FakeModel:
    """Stands in for InferenceClient.chat and records what was sent."""

    def __init__(self, reply=None, error=None):
        self.reply, self.error, self.calls = reply, error, []

    async def chat(self, messages, **kwargs):
        self.calls.append(messages)
        if self.error:
            raise self.error
        reply = self.reply(messages) if callable(self.reply) else self.reply
        return reply, METRICS


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    """No Redis limit and no metrics rows in these tests (each is tested on its own)."""

    async def ok(*_):
        return None

    monkeypatch.setattr(guest_chat, "check_guest_chat_limit", ok)
    monkeypatch.setattr(guest_chat, "record_metrics", ok)


@pytest.fixture
def model():
    def use(fake):
        app.state.inference_client = fake
        return fake

    yield use
    if hasattr(app.state, "inference_client"):
        del app.state.inference_client


async def _guest(client, db_session, seed, slug, language="en", avoid=()):
    await seed_data(load_seed_data(seed), db_session, rotate_qr=False)
    r = (await db_session.execute(select(Restaurant).where(Restaurant.slug == slug))).scalar_one()
    table = (
        (await db_session.execute(select(DiningTable).where(DiningTable.restaurant_id == r.id)))
        .scalars()
        .first()
    )
    s = GuestSession(
        restaurant_id=r.id,
        table_id=table.id,
        language=language,
        allergens_to_avoid=list(avoid),
        dietary_preferences=["vegetarian"],
        expires_at=datetime.now(UTC) + timedelta(hours=2),
    )
    db_session.add(s)
    await db_session.flush()
    client.cookies.set(GUEST_COOKIE_NAME, sign_value(str(s.id)))
    return r, s, table


def _facts(messages) -> list[dict]:
    return json.loads(messages[0]["content"].split("Menu facts (JSON):", 1)[1])


def _signature(messages) -> dict:
    return next(f for f in _facts(messages) if f["signature"])


async def _ask(client, text):
    resp = await client.post("/api/guest/chat", json={"message": text})
    assert resp.status_code == 200, resp.text
    return resp.json()


async def test_grounded_model_reply_is_kept_with_its_dish(client, db_session, model):
    await _guest(client, db_session, *TIKKA)

    def reply(messages):
        d = _signature(messages)
        return {"reply": f"Our {d['name']} is {d['price']}.", "dish_ids": [d["id"]], "topic": "menu"}

    fake = model(FakeModel(reply))
    out = await _ask(client, "what's your best dish")
    d = _signature(fake.calls[0])
    assert out == {
        "reply": f"Our {d['name']} is {d['price']}.",
        "dishes": [
            {
                "id": d["id"],
                "name": d["name"],
                "price": d["price"],  # the card's price is the server's figure
                "serves": d["serves"] or next((s["serves"] for s in d["sizes"] if s["serves"]), None),
                "signature": True,
            }
        ],
        "source": "model",
    }
    assert d["price"].startswith("£")


async def test_invented_number_gets_the_code_answer(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel({"reply": "Our lamb chops feed 7 people for £3.", "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "what's your best dish")
    assert out["source"] == "code"
    assert "7 people" not in out["reply"]
    assert out["reply"].startswith("The kitchen's signature:")
    assert out["dishes"]  # signature dishes, so the guest can still tap through


async def test_other_question_with_a_bad_number_gets_ask_staff(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel({"reply": "We close at 11.", "dish_ids": [], "topic": "other"}))
    out = await _ask(client, "when do you close")
    assert out == {
        "reply": "Your waiter can't answer that right now — please ask a member of staff.",
        "dishes": [],
        "source": "code",
    }


async def test_foreign_and_unknown_dish_ids_are_dropped(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    ids = [str(uuid.uuid4()), "not-an-id"]
    model(FakeModel({"reply": "Try these.", "dish_ids": ids, "topic": "menu"}))
    out = await _ask(client, "anything light?")
    assert out["dishes"] == [] and out["source"] == "model"


@pytest.mark.parametrize(
    ("seed", "lang", "question", "start"),
    [
        (ANGEETHI, "en", "Is the Chicken Karahi safe for a nut allergy?", "I can't confirm"),
        (ANGEETHI, "ur", "کیا اس میں مونگ پھلی ہے؟", "میں کسی ڈش"),
        (NOOR, "ar", "هل يحتوي على مكسرات؟", "لا أستطيع"),
    ],
)
async def test_allergy_questions_get_fixed_text_without_a_model_call(
    client, db_session, model, seed, lang, question, start
):
    await _guest(client, db_session, *seed, language=lang)
    fake = model(FakeModel({"reply": "Totally safe!", "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, question)
    assert out["source"] == "code" and out["reply"].startswith(start)
    assert fake.calls == []


async def test_allergy_text_names_the_dish_and_its_data_allergens(client, db_session, model):
    await _guest(client, db_session, *ANGEETHI)
    model(FakeModel(None))
    out = await _ask(client, "Is the Chicken Karahi safe for a nut allergy?")
    assert out["reply"].startswith(
        "I can't confirm a dish is safe for an allergy. Chicken Karahi lists"
    )
    assert out["dishes"][0]["name"] == "Chicken Karahi"


async def test_model_topic_allergy_is_replaced(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel({"reply": "It's fine for you.", "dish_ids": [], "topic": "allergy_safety"}))
    out = await _ask(client, "can my daughter have the pie")
    assert out["reply"].startswith("I can't confirm")


async def test_nothing_personal_reaches_the_model(client, db_session, model):
    _, s, table = await _guest(client, db_session, *TIKKA, avoid=["sesame"])
    fake = model(FakeModel({"reply": "Hello.", "dish_ids": [], "topic": "other"}))
    await _ask(client, "hello")
    sent = json.dumps(fake.calls[0], ensure_ascii=False)
    for secret in (str(s.id), str(table.id), table.qr_token, "allergens_to_avoid", "dietary_preferences"):
        assert secret not in sent
    assert fake.calls[0][-1] == {"role": "user", "content": "hello"}
    assert "€" not in sent


async def test_arabic_session_gets_arabic_names_and_reply_language(client, db_session, model):
    await _guest(client, db_session, *NOOR, language="ar")
    fake = model(FakeModel({"reply": "أهلًا.", "dish_ids": [], "topic": "other"}))
    await _ask(client, "مرحبا")
    names = [f["name"] for f in _facts(fake.calls[0])]
    assert any("\u0600" <= ch <= "\u06ff" for n in names for ch in n)
    assert "in Arabic" in fake.calls[0][0]["content"]


@pytest.mark.parametrize(
    "error",
    [RuntimeError("model down"), HTTPException(status_code=503, detail={"error": "ai_unavailable"})],
)
async def test_model_failure_and_daily_cap_give_the_code_answer(client, db_session, model, error):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel(error=error))
    out = await _ask(client, "what do you recommend?")
    assert out["source"] == "code" and out["reply"].startswith("The kitchen's signature:")


async def test_session_limit_still_stops_the_model(client, db_session, model, monkeypatch):
    await _guest(client, db_session, *TIKKA)

    async def over(_):
        raise HTTPException(status_code=429, detail="limit")

    monkeypatch.setattr(guest_chat, "check_guest_chat_limit", over)
    fake = model(FakeModel({"reply": "x", "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "what's good?")
    assert fake.calls == [] and out["source"] == "code"


async def test_no_model_client_still_answers(client, db_session):
    await _guest(client, db_session, *TIKKA)
    out = await _ask(client, "best dish?")
    assert out["source"] == "code" and out["dishes"]
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_route.py -v`
Expected: FAIL. The response still has `suggested_items` and no `dishes`/`source`, and `_build_menu_context` no longer exists.

- [ ] **Step 3: Replace the chat schemas**

In `services/api/src/schemas/guest.py`, replace `ChatMessageRequest`, `ChatSuggestedItem`, `ChatMessageResponse` and `AIChatResult` with the code below. Add `from typing import Literal` and import `Field` from `pydantic` if they are missing.

```python
class ChatMessageRequest(BaseModel):
    message: str = Field(min_length=1, max_length=500)


class WaiterDish(BaseModel):
    """A dish card under the reply. Every field comes from the server's facts, never the model."""

    id: uuid.UUID
    name: str
    price: str  # already formatted in the venue's currency, e.g. "Rs 2,100"
    serves: str | None = None  # "2" or "3–4"
    signature: bool = False  # shown as "Top pick"


class ChatMessageResponse(BaseModel):
    reply: str
    dishes: list[WaiterDish] = []
    # "code" when the server's own text replaced or stood in for the model.
    source: Literal["model", "code"]


class WaiterModelResult(BaseModel):
    """What the model must return; anything else counts as a model failure."""

    reply: str = Field(min_length=1, max_length=600)
    dish_ids: list[str] = []
    topic: Literal["menu", "allergy_safety", "other"] = "menu"
```

Run `grep -rn "AIChatResult\|ChatSuggestedItem\|suggested_items" services/`. The only remaining hits should be in `guest_chat.py`, and Step 4 removes those.

- [ ] **Step 4: Rewrite `handle_guest_chat`**

In `services/api/src/services/guest_chat.py`:
- Replace the module docstring with:
  `"""The venue's waiter: answers menu questions from server-built facts; code checks every reply."""`
- Imports:
  - Remove `from src.schemas.guest import AIChatResult`.
  - Add `import json`, `from dataclasses import dataclass`, and `UTC` to the `datetime` import.
  - Add `from src.models.restaurant import Restaurant`, `from src.schemas.guest import WaiterModelResult` and `from src.services.narrative import numbers_grounded`.
  - Add `from src.services.waiter_text import allergen_list, is_allergy_question, is_best_question, say, separator`.
  - Under `TYPE_CHECKING`, add `from src.models.session import GuestSession`.
- Replace the old `handle_guest_chat` with:

```python
LANGUAGE_NAMES = {"en": "English", "ur": "Urdu", "ar": "Arabic"}


@dataclass
class WaiterAnswer:
    reply: str
    dishes: list[dict]  # [{"id", "name", "price", "serves", "signature"}]
    source: str  # "model" | "code"


def _system_prompt(venue: str, language: str, facts: list[dict]) -> str:
    # Fixed on the server; the guest's words are only ever the user message.
    return (
        f"You are the waiter at {venue}. Answer the guest's question about the menu in "
        f"{LANGUAGE_NAMES.get(language, 'English')}, warmly, in at most 3 short sentences "
        "meant to be spoken aloud. Use only the menu facts below. Never invent or compute a "
        "price, size, serving size or any other number: repeat numbers exactly as written in "
        "the facts, in Latin digits. Never say a dish is safe for an allergy. Never mention "
        "any other restaurant or the software you run on. Return JSON: "
        '{"reply": "<text>", "dish_ids": ["<id from the facts>"], '
        '"topic": "menu" | "allergy_safety" | "other"} with at most 3 dish_ids.\n'
        f"Menu facts (JSON):\n{json.dumps(facts, ensure_ascii=False)}"
    )


def _dish_serves(f: dict) -> str | None:
    """The dish's own figure, else its first size's."""
    return f["serves"] or next((s["serves"] for s in f["sizes"] if s["serves"]), None)


def _card(f: dict) -> dict:
    return {
        "id": f["id"],
        "name": f["name"],
        "price": f["price"],
        "serves": _dish_serves(f),
        "signature": f["signature"],
    }


def _entry(f: dict, language: str) -> str:
    serves = _dish_serves(f)
    extra = f", {say(language, 'serves', n=serves)}" if serves else ""
    return f"{f['name']} ({f['price']}{extra})"


def code_answer(message: str, facts: list[dict], language: str) -> tuple[str, list[str]]:
    """When the model can't be used: the best dishes for a 'best' question, else ask staff."""
    signature = [f for f in facts if f["signature"]][:3]
    most = [f for f in facts if f["most_ordered"] and not f["signature"]][:3]
    if not is_best_question(message) or not (signature or most):
        return say(language, "unavailable"), []
    sep = separator(language)
    parts = []
    if signature:
        parts.append(say(language, "signature", dishes=sep.join(_entry(f, language) for f in signature)))
    if most:
        parts.append(say(language, "most_ordered", dishes=sep.join(_entry(f, language) for f in most)))
    return " ".join(parts), [f["id"] for f in (signature + most)[:3]]


def safety_answer(
    message: str, facts: list[dict], model_ids: list[str], language: str
) -> tuple[str, list[str]]:
    """Fixed text; the dish and its allergens come from data, never from the model."""
    lowered = message.casefold()
    dish = next((f for f in facts if f["name"].casefold() in lowered), None)
    if dish is None and model_ids:
        dish = next(f for f in facts if f["id"] == model_ids[0])
    if dish is None:
        return say(language, "allergy_plain"), []
    codes = list(dict.fromkeys(dish["allergens"] + dish["choices_may_add"]))
    if not codes:
        return say(language, "allergy_none_listed", dish=dish["name"]), [dish["id"]]
    reply = say(
        language, "allergy_named", dish=dish["name"], allergens=allergen_list(codes, language)
    )
    return reply, [dish["id"]]


async def handle_guest_chat(
    *,
    inference: InferenceClient | None,
    db: AsyncSession,
    session: GuestSession,
    message: str,
) -> WaiterAnswer:
    restaurant = await db.get(Restaurant, session.restaurant_id)
    items = list(
        (
            await db.execute(
                select(MenuItem)
                .options(
                    selectinload(MenuItem.translations),
                    selectinload(MenuItem.options),
                    selectinload(MenuItem.choice_groups).selectinload(MenuChoiceGroup.choices),
                )
                .where(MenuItem.restaurant_id == restaurant.id, MenuItem.deleted_at.is_(None))
                .order_by(MenuItem.sort_order)
            )
        ).scalars()
    )
    language = session.language
    facts = waiter_facts(
        items,
        language=language,
        default_language=restaurant.default_language,
        currency=restaurant.currency,
        most_ordered=set(await most_ordered_ids(db, restaurant.id, datetime.now(UTC))),
    )
    cards = {f["id"]: _card(f) for f in facts}

    def answer(reply: str, ids: list[str], source: str) -> WaiterAnswer:
        return WaiterAnswer(reply, [cards[i] for i in ids], source)

    # Allergy questions never reach the model.
    if is_allergy_question(message):
        return answer(*safety_answer(message, facts, [], language), "code")

    out: WaiterModelResult | None = None
    try:
        await check_guest_chat_limit(str(session.id))  # still counted; over it, code answers
        if inference is None:
            raise RuntimeError("no model client")
        result, metrics = await inference.chat(
            [
                {"role": "system", "content": _system_prompt(restaurant.name, language, facts)},
                {"role": "user", "content": message},
            ],
            schema=WaiterModelResult,
            response_format={"type": "json_object"},
        )
        await record_metrics(db, metrics)
        out = WaiterModelResult.model_validate(
            result.model_dump() if hasattr(result, "model_dump") else result
        )
    except Exception as exc:  # limit, cap, network or bad JSON: the code answers instead
        logger.info("waiter fallback: %s", type(exc).__name__)

    if out is None:
        return answer(*code_answer(message, facts, language), "code")
    ids = list(dict.fromkeys(i for i in out.dish_ids if i in cards))[:3]
    if out.topic == "allergy_safety":
        return answer(*safety_answer(message, facts, ids, language), "code")
    # Dish ids are UUIDs: their digits are not facts the reply may repeat.
    grounding = [{k: v for k, v in f.items() if k != "id"} for f in facts]
    if not numbers_grounded(out.reply, grounding):
        return answer(*code_answer(message, facts, language), "code")
    return answer(out.reply, ids, "model")
```

- [ ] **Step 5: Rewrite the route**

In `services/api/src/routers/guest.py`:
- Import `get_optional_inference_client` from `src.inference.client`, and `WaiterDish` from `src.schemas.guest`.
- Replace the `guest_chat` function and its decorator with:

```python
@router.post(
    "/chat",
    response_model=ChatMessageResponse,
    status_code=status.HTTP_200_OK,
    responses={401: {"description": "Unauthenticated or expired session"}},
)
async def guest_chat(
    payload: ChatMessageRequest,
    session: GuestSession = Depends(get_current_guest_session),
    db: AsyncSession = Depends(get_db),
    inference: InferenceClient | None = Depends(get_optional_inference_client),
) -> ChatMessageResponse:
    """Ask the venue's waiter. Typed and spoken questions take this same path.

    The server builds the facts. Over the session limit, past the daily cap or without a
    model, the guest still gets the code-built answer.
    """
    result = await handle_guest_chat(
        inference=inference, db=db, session=session, message=payload.message
    )
    return ChatMessageResponse(
        reply=result.reply,
        dishes=[WaiterDish(**d) for d in result.dishes],
        source=result.source,
    )
```

If `get_inference_client` is no longer used anywhere in `guest.py`, remove its import; ruff will flag it.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_waiter_route.py tests/test_waiter_facts.py tests/test_waiter_text.py tests/test_ai_privacy.py -v`
Expected: PASS.

On failures:
- If the grounded-reply test fails on a price like `£14.50`, remember that `numbers_grounded` rounds each fact to the reply's precision, so `14.50` matches `14.5`. Check that the fake builds its reply from `d['price']`.
- If the no-client test gets a 503, the route is still using `get_inference_client`.

- [ ] **Step 7: Lint and commit**

Run: `uv run --project services/api ruff check services/ scripts/`, then `uv run --project services/api ruff format services/api/src services/api/tests`.

```bash
git add services/api/src/schemas/guest.py services/api/src/services/guest_chat.py services/api/src/routers/guest.py services/api/tests/test_waiter_route.py
git commit -m "feat(waiter): guest chat becomes the venue's waiter; code checks allergy, numbers and dish ids"
```

---

### Task 8: Mock provider waiter replies

**Files:**
- Modify: `services/inference/mock/src/canned.py`

The mock server has no test suite. Task 13's browser tests cover it end to end, so keep this logic small.

- [ ] **Step 1: Add the waiter reply**

In `services/inference/mock/src/canned.py`, add `import json` and `import re` at the top. Add this before `get_canned_response`:

```python
_WAITER_SAYS = {
    "en": ("Our {name} is the kitchen's signature.", "The {name} serves {serves}."),
    "ur": ("ہماری خاص ڈش {name} ہے۔", "{name} {serves} افراد کے لیے کافی ہے۔"),
    "ar": ("طبقنا المميز هو {name}.", "{name} يكفي {serves}."),
}
_SERVES_Q = re.compile(r"how many|serves|people|feed|کتنے|افراد|أشخاص|يكفي", re.IGNORECASE)


def waiter_reply(messages: list) -> dict:
    """Canned waiter answers built from the facts the API sent, so every number is grounded."""
    system = next(m["content"] for m in messages if m.get("role") == "system")
    question = next((m["content"] for m in reversed(messages) if m.get("role") == "user"), "")
    facts = json.loads(system.split("Menu facts (JSON):", 1)[1])
    lang = "ar" if " in Arabic" in system else "ur" if " in Urdu" in system else "en"
    if "invent a number" in question.lower():  # hook for a reply the API must replace
        return {"reply": "Our dishes feed 99 people.", "dish_ids": [], "topic": "menu"}
    dish = next((f for f in facts if f["signature"]), facts[0] if facts else None)
    if dish is None:
        return {"reply": "Please ask a member of staff.", "dish_ids": [], "topic": "other"}
    serves = dish["serves"] or next((s["serves"] for s in dish["sizes"] if s["serves"]), None)
    best, size = _WAITER_SAYS[lang]
    if _SERVES_Q.search(question) and serves:
        reply = size.format(name=dish["name"], serves=serves)
    else:
        reply = best.format(name=dish["name"])
    return {"reply": reply, "dish_ids": [dish["id"]], "topic": "menu"}
```

In `get_canned_response`, make this the first check inside `if messages:`, before the `all_text` routing:

```python
        system = next((m.get("content", "") for m in messages if m.get("role") == "system"), "")
        if isinstance(system, str) and "Menu facts (JSON):" in system:
            return waiter_reply(messages)
```

- [ ] **Step 2: Check it by hand**

Run from the repo root:

```bash
python -I -c "import sys,json; sys.path.insert(0,'services/inference/mock'); from src.canned import get_canned_response as g; f=[{'id':'a','name':'Lamb Chops','signature':True,'serves':'1','sizes':[]}]; s='You are the waiter at X ... in English ... Menu facts (JSON):\n'+json.dumps(f); print(g('m',[{'role':'system','content':s},{'role':'user','content':'best dish?'}])); print(g('m',[{'role':'system','content':s},{'role':'user','content':'how many people?'}]))"
```

Expected:

```
{'reply': "Our Lamb Chops is the kitchen's signature.", 'dish_ids': ['a'], 'topic': 'menu'}
{'reply': 'The Lamb Chops serves 1.', 'dish_ids': ['a'], 'topic': 'menu'}
```

If the import fails, check how `services/inference/mock/src/main.py` imports `canned`, and change only the `sys.path` part.

- [ ] **Step 3: Commit**

```bash
git add services/inference/mock/src/canned.py
git commit -m "feat(mock): canned waiter replies built from the facts the API sends"
```

---

### Task 9: Serving sizes on the guest menu and dish sheet

**Files:**
- Modify: `services/api/src/schemas/guest.py` (`GuestMenuOption` line 74, `GuestMenuItemResponse` line 108)
- Modify: `services/api/src/routers/guest.py` (guest menu builder near line 380)
- Create: `apps/guest-web/src/lib/serves.ts`, `apps/guest-web/src/lib/serves.test.ts`
- Modify: `apps/guest-web/src/i18n/{types,en,ur,ar}.ts` (`dish.serves`)
- Modify: `apps/guest-web/src/components/DishSheet.tsx`; `apps/guest-web/src/app/[lang]/menu/page.tsx` (types only)
- Test: append to `services/api/tests/test_seed_serves.py`

- [ ] **Step 1: Write the failing API test**

Find the guest menu path with `grep -n '"/menu"' services/api/src/routers/guest.py`. If it is not `/api/guest/menu`, use the real path below. Then append to `services/api/tests/test_seed_serves.py`:

```python
async def test_guest_menu_shows_serves(client, db_session):
    from datetime import UTC, datetime, timedelta

    from src.auth import GUEST_COOKIE_NAME, sign_value
    from src.models.session import GuestSession

    items = await _items(db_session, "angeethi-house")
    s = GuestSession(
        restaurant_id=items[0].restaurant_id,
        language="en",
        expires_at=datetime.now(UTC) + timedelta(hours=2),
    )
    db_session.add(s)
    await db_session.flush()
    client.cookies.set(GUEST_COOKIE_NAME, sign_value(str(s.id)))
    menu = (await client.get("/api/guest/menu")).json()
    karahi = next(i for i in menu["items"] if i["name"] == "Chicken Karahi")
    assert [(o["serves_min"], o["serves_max"]) for o in karahi["options"]] == [(2, None), (3, 4)]
    raita = next(i for i in menu["items"] if i["name"] == "Raita")
    assert (raita["serves_min"], raita["serves_max"]) == (2, None)
```

- [ ] **Step 2: Run it to verify it fails**

Run: `docker compose build api-test && docker compose run --rm api-test pytest tests/test_seed_serves.py::test_guest_menu_shows_serves -v`
Expected: FAIL with `KeyError: 'serves_min'`.

- [ ] **Step 3: Add the fields**

In `services/api/src/schemas/guest.py`, add `serves_min: int | None = None` and `serves_max: int | None = None` in two places: after `price` in `GuestMenuOption`, and after `image_url` in `GuestMenuItemResponse`.

In the guest menu builder in `services/api/src/routers/guest.py`:
- Change the option line to `GuestMenuOption(id=o.id, label=_label(o, session.language), price=o.price, serves_min=o.serves_min, serves_max=o.serves_max)`.
- Add `serves_min=item.serves_min, serves_max=item.serves_max,` after `image_url=item.image_url,` in the `GuestMenuItemResponse(...)` call.

- [ ] **Step 4: Run it to verify it passes**

Run the Step 2 command. Expected: PASS.

- [ ] **Step 5: Write the failing guest unit test**

`apps/guest-web/src/lib/serves.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { servesFigure } from "./serves";

describe("servesFigure", () => {
  it("formats one number, a range, or nothing", () => {
    expect(servesFigure(null, null)).toBeNull();
    expect(servesFigure(undefined, undefined)).toBeNull();
    expect(servesFigure(2, null)).toBe("2");
    expect(servesFigure(2, 2)).toBe("2");
    expect(servesFigure(3, 4)).toBe("3–4");
  });
});
```

Run: `pnpm --filter guest-web exec vitest run src/lib/serves.test.ts`
Expected: FAIL. Vitest can't resolve `./serves`.

- [ ] **Step 6: Implement it and show it on the dish sheet**

`apps/guest-web/src/lib/serves.ts`:

```ts
/** "2", "3–4", or null when the venue hasn't said. Latin digits in every language. */
export function servesFigure(min?: number | null, max?: number | null): string | null {
  if (min == null) return null;
  return max != null && max !== min ? `${min}–${max}` : String(min);
}
```

In the i18n files, add the `serves` key to the `dish` block:
- `types.ts`: `serves: string;`
- `en.ts`: `serves: "Serves {n}",`
- `ur.ts`: `serves: "{n} افراد کے لیے",`
- `ar.ts`: `serves: "يكفي {n}",`

In `apps/guest-web/src/components/DishSheet.tsx`:
- Import `servesFigure` from `../lib/serves`.
- In `DishSheetItem`, add `serves_min?: number | null; serves_max?: number | null;`.
- Change the `options` element type to `{ id: string; label: string; price: string; serves_min?: number | null; serves_max?: number | null }`.
- Right after the description paragraph, add:

```tsx
      {sizes.length === 0 && servesFigure(item.serves_min, item.serves_max) && (
        <p className="text-sm text-ink-muted">
          {dict.dish.serves.replace("{n}", servesFigure(item.serves_min, item.serves_max)!)}
        </p>
      )}
```

- In the size row, between the label span and the price span, add:

```tsx
              {servesFigure(s.serves_min, s.serves_max) && (
                <span className="text-xs text-ink-muted">
                  {dict.dish.serves.replace("{n}", servesFigure(s.serves_min, s.serves_max)!)}
                </span>
              )}
```

In `apps/guest-web/src/app/[lang]/menu/page.tsx`, add `serves_min?: number | null; serves_max?: number | null;` to both the `MenuItem` and `MenuOption` interfaces.

- [ ] **Step 7: Run the guest tests**

Run: `pnpm --filter guest-web exec vitest run`
Expected: PASS. The i18n completeness test checks the new `dish.serves` key in all three dictionaries.

- [ ] **Step 8: Commit**

```bash
git add services/api/src/schemas/guest.py services/api/src/routers/guest.py services/api/tests/test_seed_serves.py apps/guest-web/src/lib/serves.ts apps/guest-web/src/lib/serves.test.ts apps/guest-web/src/i18n apps/guest-web/src/components/DishSheet.tsx "apps/guest-web/src/app/[lang]/menu/page.tsx"
git commit -m "feat(guest): dish sheet shows how many a dish or size serves"
```

---

### Task 10: Regenerate the API client types

**Files:**
- Modify: `packages/api-client/openapi.json`, `packages/api-client/src/generated/schema.d.ts`

- [ ] **Step 1: Start the stack with the mock model**

Run: `LLM_PROVIDER=mock DEMO_MODE=true docker compose up -d --build`
Wait until `curl -s http://127.0.0.1:8000/api/health` answers.

- [ ] **Step 2: Regenerate**

```bash
docker compose exec -T api python scripts/export_openapi.py > packages/api-client/openapi.json
pnpm --filter api-client generate
```

Expected:
- `grep -n "WaiterDish\|serves_min" packages/api-client/src/generated/schema.d.ts` finds both names.
- `grep -n "suggested_items" packages/api-client/src/generated/schema.d.ts` finds nothing.

- [ ] **Step 3: Type-check every app**

Run: `pnpm -r lint`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/api-client/openapi.json packages/api-client/src/generated/schema.d.ts
git commit -m "chore(api-client): regenerate for the waiter response and serving sizes"
```

---

### Task 11: Browser speech helpers

**Files:**
- Create: `apps/guest-web/src/lib/speech.ts`
- Test: `apps/guest-web/src/lib/speech.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { pickVoice, readSpeakOn, recognitionCtor, speechLang, transcriptOf, writeSpeakOn } from "./speech";

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  } as unknown as Storage;
};
const blocked = (): Storage => {
  throw new Error("storage blocked");
};

describe("speech", () => {
  it("listens in the page language", () => {
    expect(speechLang("en")).toBe("en-GB");
    expect(speechLang("ur")).toBe("ur-PK");
    expect(speechLang("ar")).toBe("ar-AE");
    expect(speechLang("fr")).toBe("en-GB");
  });

  it("finds a recogniser, prefixed or not, or none", () => {
    class R {}
    expect(recognitionCtor({ SpeechRecognition: R } as unknown as Window)).toBe(R);
    expect(recognitionCtor({ webkitSpeechRecognition: R } as unknown as Window)).toBe(R);
    expect(recognitionCtor({} as Window)).toBeNull();
  });

  it("picks the exact voice, then the language, else none", () => {
    const voices = [
      { lang: "en-US", name: "US" },
      { lang: "ar-SA", name: "Saudi" },
      { lang: "en_GB", name: "UK" },
    ];
    expect(pickVoice(voices, "en-GB")?.name).toBe("UK");
    expect(pickVoice(voices, "ar-AE")?.name).toBe("Saudi");
    expect(pickVoice(voices, "ur-PK")).toBeNull();
    expect(pickVoice([], "en-GB")).toBeNull();
  });

  it("joins the recognised words", () => {
    const results = [
      Object.assign([{ transcript: "what's your " }], { isFinal: true }),
      Object.assign([{ transcript: "best dish" }], { isFinal: false }),
    ];
    expect(transcriptOf(results)).toBe("what's your best dish");
  });

  it("keeps the speaker choice, and survives missing storage", () => {
    const store = memory();
    expect(readSpeakOn(() => store)).toBe(true);
    writeSpeakOn(false, () => store);
    expect(readSpeakOn(() => store)).toBe(false);
    expect(readSpeakOn(blocked)).toBe(true);
    expect(() => writeSpeakOn(false, blocked)).not.toThrow();
    expect(readSpeakOn(() => null)).toBe(true);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter guest-web exec vitest run src/lib/speech.test.ts`
Expected: FAIL. Vitest can't resolve `./speech`.

- [ ] **Step 3: Implement**

`apps/guest-web/src/lib/speech.ts`:

```ts
/** Browser speech for the waiter: the phone recognises and speaks; audio never reaches us. */

const SPEECH_LANG: Record<string, string> = { en: "en-GB", ur: "ur-PK", ar: "ar-AE" };

export function speechLang(locale: string): string {
  return SPEECH_LANG[locale] ?? "en-GB";
}

type Results = ArrayLike<ArrayLike<{ transcript: string }>>;

export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: Results }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export type RecognitionCtor = new () => RecognitionLike;

export function recognitionCtor(
  w: Window | undefined = typeof window === "undefined" ? undefined : window,
): RecognitionCtor | null {
  if (!w) return null;
  const x = w as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return x.SpeechRecognition ?? x.webkitSpeechRecognition ?? null;
}

export function transcriptOf(results: Results): string {
  return Array.from(results, (r) => r[0]?.transcript ?? "").join("");
}

/** Exact language-region first (some phones write en_GB), then the same language, else none. */
export function pickVoice<V extends { lang: string }>(voices: readonly V[], tag: string): V | null {
  const norm = (l: string) => l.toLowerCase().replace("_", "-");
  const want = norm(tag);
  const base = want.split("-")[0];
  return (
    voices.find((v) => norm(v.lang) === want) ??
    voices.find((v) => norm(v.lang).split("-")[0] === base) ??
    null
  );
}

const KEY = "waiter-voice";
const local = () => (typeof window === "undefined" ? null : window.localStorage);

export function readSpeakOn(storage: () => Storage | null = local): boolean {
  try {
    return storage()?.getItem(KEY) !== "off";
  } catch {
    return true; // storage blocked (private mode): speak by default
  }
}

export function writeSpeakOn(on: boolean, storage: () => Storage | null = local): void {
  try {
    storage()?.setItem(KEY, on ? "on" : "off");
  } catch {
    // storage blocked: the choice lasts until the page closes
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter guest-web exec vitest run src/lib/speech.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/guest-web/src/lib/speech.ts apps/guest-web/src/lib/speech.test.ts
git commit -m "feat(guest): speech helpers — page language, voice choice, safe speaker setting"
```

---

### Task 12: The voice waiter panel

**Files:**
- Modify: `apps/guest-web/src/i18n/{types,en,ur,ar}.ts` (`ui` block, after `chatOffline`)
- Modify: `apps/guest-web/src/components/chat-panel.tsx`
- Modify: `apps/guest-web/src/app/[lang]/menu/page.tsx` (`<ChatPanel locale={lang} docked />`, line ~596)
- Test: `apps/guest-web/src/components/chat-panel.test.tsx`

- [ ] **Step 1: Add the strings**

`types.ts`: in `ui`, after `chatOffline: string;`, add:

```ts
    waiterMic: string;
    waiterStopListening: string;
    waiterListening: string;
    waiterSpeechNote: string;
    waiterMicBlocked: string;
    waiterNotHeard: string;
    waiterNoVoice: string;
    waiterSpeakOn: string;
    waiterStopSpeaking: string;
    waiterSeeDish: string;
    waiterTopPick: string;
```

`en.ts`:

```ts
    waiterMic: "Talk to your waiter",
    waiterStopListening: "Stop listening",
    waiterListening: "Listening…",
    waiterSpeechNote: "Your phone's speech service turns your voice into text.",
    waiterMicBlocked: "Allow the microphone to talk to your waiter, or type your question.",
    waiterNotHeard: "I didn't catch that — tap the mic and try again.",
    waiterNoVoice: "Voice not available on this phone",
    waiterSpeakOn: "Read replies aloud",
    waiterStopSpeaking: "Stop speaking",
    waiterSeeDish: "See {dish}",
    waiterTopPick: "Top pick",
```

`ur.ts` (draft translation):

```ts
    waiterMic: "ویٹر سے بات کریں",
    waiterStopListening: "سننا بند کریں",
    waiterListening: "سن رہے ہیں…",
    waiterSpeechNote: "آپ کے فون کی اسپیچ سروس آپ کی آواز کو متن میں بدلتی ہے۔",
    waiterMicBlocked: "ویٹر سے بات کرنے کے لیے مائیکروفون کی اجازت دیں، یا اپنا سوال لکھیں۔",
    waiterNotHeard: "میں سن نہیں سکا — مائیک دبا کر دوبارہ کوشش کریں۔",
    waiterNoVoice: "اس فون پر آواز دستیاب نہیں",
    waiterSpeakOn: "جواب بول کر سنائیں",
    waiterStopSpeaking: "بولنا بند کریں",
    waiterSeeDish: "{dish} دیکھیں",
    waiterTopPick: "خاص انتخاب",
```

`ar.ts` (draft translation):

```ts
    waiterMic: "تحدّث مع النادل",
    waiterStopListening: "إيقاف الاستماع",
    waiterListening: "جارٍ الاستماع…",
    waiterSpeechNote: "خدمة الكلام في هاتفك تحوّل صوتك إلى نص.",
    waiterMicBlocked: "اسمح باستخدام الميكروفون للتحدث مع النادل، أو اكتب سؤالك.",
    waiterNotHeard: "لم أسمعك جيدًا — اضغط على الميكروفون وحاول مرة أخرى.",
    waiterNoVoice: "الصوت غير متاح على هذا الهاتف",
    waiterSpeakOn: "قراءة الردود بصوت عالٍ",
    waiterStopSpeaking: "إيقاف الكلام",
    waiterSeeDish: "عرض {dish}",
    waiterTopPick: "اختيارنا المميز",
```

- [ ] **Step 2: Write the failing panel test**

`apps/guest-web/src/components/chat-panel.test.tsx`:

```tsx
// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatPanel } from "./chat-panel";

vi.mock("./BrandShell", () => ({ useVenue: () => ({ name: "Tikka Town" }) }));

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = true;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {}
  stop() {
    this.onend?.();
  }
  abort() {}
  hear(text: string) {
    this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    this.onend?.();
  }
}

const reply = {
  reply: "Our Lamb Chops is the kitchen's signature.",
  dishes: [{ id: "d1", name: "Lamb Chops", price: "£14.50", serves: "1", signature: true }],
  source: "model",
};
const w = window as unknown as Record<string, unknown>;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete w.SpeechRecognition;
  FakeRecognition.last = null;
});

const open = (name = "Ask Tikka Town") => fireEvent.click(screen.getByRole("button", { name }));
const type = (text: string) => {
  fireEvent.change(screen.getByPlaceholderText(/Ask about dishes/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
};

describe("ChatPanel waiter", () => {
  it("hides the mic without speech support but still types", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" onSeeDish={() => {}} />);
    open();
    expect(screen.queryByRole("button", { name: "Talk to your waiter" })).toBeNull();
    type("best?");
    await waitFor(() => expect(screen.getByText(reply.reply)).toBeTruthy());
  });

  it("listens in the page language, sends what it heard and offers the dish", async () => {
    w.SpeechRecognition = FakeRecognition;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(reply)));
    vi.stubGlobal("fetch", fetchMock);
    const onSeeDish = vi.fn();
    render(<ChatPanel locale="ar" onSeeDish={onSeeDish} />);
    open("اسأل Tikka Town");
    fireEvent.click(await screen.findByRole("button", { name: "تحدّث مع النادل" }));
    expect(FakeRecognition.last!.lang).toBe("ar-AE");
    act(() => FakeRecognition.last!.hear("ما هو أفضل طبق؟"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ message: "ما هو أفضل طبق؟" });
    fireEvent.click(await screen.findByRole("button", { name: "عرض Lamb Chops" }));
    expect(onSeeDish).toHaveBeenCalledWith("d1");
  });

  it("shows a dish card with the server's price, serves and top pick, and adds on tap", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    const onAddDish = vi.fn();
    render(<ChatPanel locale="en" onSeeDish={() => {}} onAddDish={onAddDish} />);
    open();
    type("best?");
    const card = await screen.findByRole("group", { name: "Lamb Chops" });
    expect(card.textContent).toContain("£14.50");
    expect(card.textContent).toContain("Serves 1");
    expect(card.textContent).toContain("Top pick");
    fireEvent.click(screen.getByRole("button", { name: "Add Lamb Chops" }));
    expect(onAddDish).toHaveBeenCalledWith("d1");
  });

  it("shows the card without buttons where there is no menu", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await screen.findByRole("group", { name: "Lamb Chops" });
    expect(screen.queryByRole("button", { name: "Add Lamb Chops" })).toBeNull();
    expect(screen.queryByRole("button", { name: "See Lamb Chops" })).toBeNull();
  });

  it("says so when the microphone is refused", async () => {
    w.SpeechRecognition = FakeRecognition;
    vi.stubGlobal("fetch", vi.fn());
    render(<ChatPanel locale="en" />);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Talk to your waiter" }));
    act(() => {
      FakeRecognition.last!.onerror?.({ error: "not-allowed" });
      FakeRecognition.last!.onend?.();
    });
    expect(
      screen.getByText("Allow the microphone to talk to your waiter, or type your question."),
    ).toBeTruthy();
  });

  it("shows the reply as text when the phone has no voice for the language", async () => {
    vi.stubGlobal("speechSynthesis", { getVoices: () => [], speak: vi.fn(), cancel: vi.fn() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await waitFor(() => expect(screen.getByText("Voice not available on this phone")).toBeTruthy());
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `pnpm --filter guest-web exec vitest run src/components/chat-panel.test.tsx`
Expected: FAIL. The panel has no mic button and no dish cards yet.

- [ ] **Step 4: Rewrite the panel**

Replace `apps/guest-web/src/components/chat-panel.tsx` with:

```tsx
"use client";

import React, { useEffect, useRef, useState } from "react";
import { getDictionary, withVenue } from "../i18n";
import { useVenue } from "./BrandShell";
import {
  pickVoice,
  readSpeakOn,
  recognitionCtor,
  speechLang,
  transcriptOf,
  writeSpeakOn,
  type RecognitionLike,
} from "../lib/speech";

export interface ChatPanelProps {
  locale?: string;
  /** Placed by the parent (e.g. in the menu's bottom stack) instead of floating over the page. */
  docked?: boolean;
  /** Opens a dish's normal sheet. Without it the dish cards carry no "See" button. */
  onSeeDish?: (id: string) => void;
  /** Does what the menu's "+" does for the dish. Without it the dish cards carry no "Add" button. */
  onAddDish?: (id: string) => void;
}

interface WaiterDish {
  id: string;
  name: string;
  price: string;
  serves?: string | null;
  signature?: boolean;
}

interface ChatMessage {
  sender: "user" | "assistant";
  text: string;
  dishes?: WaiterDish[];
  noVoice?: boolean;
}

export function ChatPanel({ locale = "en", docked = false, onSeeDish, onAddDish }: ChatPanelProps) {
  const dict = getDictionary(locale);
  const { name } = useVenue();
  const title = withVenue(dict.ui.chatTitle, name);
  const [isOpen, setIsOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  // Decided after mount so the server render and the first client render agree.
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [speechNote, setSpeechNote] = useState<string | null>(null);
  const [speakOn, setSpeakOn] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const recRef = useRef<RecognitionLike | null>(null);

  useEffect(() => {
    setCanListen(recognitionCtor() !== null);
    setSpeakOn(readSpeakOn());
    return () => {
      recRef.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  if (hidden) {
    return null;
  }

  /** Reads the reply aloud; false when this phone has no voice for the page language. */
  const speak = (text: string): boolean => {
    const synth = window.speechSynthesis;
    // shortcut: voices that load late (Chrome's first getVoices() can be empty) count as missing for that reply.
    const voice = synth ? pickVoice(synth.getVoices(), speechLang(locale)) : null;
    if (!synth || !voice) return false;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    synth.cancel();
    synth.speak(utterance);
    setSpeaking(true);
    return true;
  };

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  const send = async (query: string) => {
    if (!query || isLoading) return;
    setMessages((prev) => [...prev, { sender: "user", text: query }]);
    setInput("");
    setIsLoading(true);
    try {
      const res = await fetch("/api/guest/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: query }),
      });
      if (res.status === 404 || res.status === 503) {
        setHidden(true);
        return;
      }
      if (res.ok) {
        const data: { reply: string; dishes?: WaiterDish[] } = await res.json();
        const noVoice = speakOn && !speak(data.reply);
        setMessages((prev) => [...prev, { sender: "assistant", text: data.reply, dishes: data.dishes ?? [], noVoice }]);
      } else {
        setMessages((prev) => [...prev, { sender: "assistant", text: dict.ui.chatUnavailable }]);
      }
    } catch {
      setMessages((prev) => [...prev, { sender: "assistant", text: dict.ui.chatOffline }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    void send(input.trim());
  };

  /** One tap, one question: listens until a pause (or a second tap), then sends. */
  const toggleMic = () => {
    if (recRef.current) {
      recRef.current.stop();
      return;
    }
    const Recognition = recognitionCtor();
    if (!Recognition) return;
    stopSpeaking();
    const rec = new Recognition();
    rec.lang = speechLang(locale);
    rec.interimResults = true;
    rec.continuous = false;
    let text = "";
    let failed = false;
    rec.onresult = (e) => {
      text = transcriptOf(e.results);
      setHeard(text);
    };
    rec.onerror = (e) => {
      failed = true;
      const refused = e.error === "not-allowed" || e.error === "service-not-allowed";
      setSpeechNote(refused ? dict.ui.waiterMicBlocked : dict.ui.waiterNotHeard);
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      setHeard("");
      if (text.trim()) void send(text.trim());
      else if (!failed) setSpeechNote(dict.ui.waiterNotHeard);
    };
    recRef.current = rec;
    setSpeechNote(null);
    setListening(true);
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
      setSpeechNote(dict.ui.waiterNotHeard);
    }
  };

  const toggleSpeak = () => {
    const next = !speakOn;
    setSpeakOn(next);
    writeSpeakOn(next);
    if (!next) stopSpeaking();
  };

  return (
    <div className={docked ? "relative" : "fixed end-4 bottom-20 sm:bottom-4 z-40"}>
      {!isOpen ? (
        <button
          onClick={() => setIsOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-terracotta hover:bg-terracotta-strong text-cream font-medium shadow-lg shadow-ink/10 transition-all text-sm active:scale-95"
          aria-label={title}
        >
          <svg className="w-4 h-4 fill-current" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M2 5a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2H6.414l-2.707 2.707A1 1 0 012 17V5z" />
          </svg>
          {title}
        </button>
      ) : (
        // Fits a 320 px phone: never wider than the screen minus its gutters, never taller than the space above the order bar.
        <div className="w-[min(20rem,calc(100vw-2rem))] sm:w-96 rounded-2xl bg-card border border-line shadow-2xl flex flex-col max-h-[min(560px,calc(100dvh-14rem))] overflow-hidden">
          <div className="px-4 py-3 bg-paper-2 border-b border-line flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-olive shrink-0" />
              <h3 className="text-sm font-semibold text-ink truncate">{title}</h3>
            </div>
            <div className="flex items-center gap-1">
              {speaking && (
                <button type="button" onClick={stopSpeaking} className="text-xs px-2 py-1 rounded border border-line text-ink">
                  {dict.ui.waiterStopSpeaking}
                </button>
              )}
              <button
                type="button"
                onClick={toggleSpeak}
                aria-pressed={speakOn}
                aria-label={dict.ui.waiterSpeakOn}
                title={dict.ui.waiterSpeakOn}
                className={`px-2 py-1 rounded ${speakOn ? "text-ink" : "text-ink-muted opacity-50"}`}
              >
                <svg aria-hidden="true" className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z" />
                </svg>
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="text-ink-muted hover:text-ink text-xs px-2 py-1 rounded"
                aria-label={dict.ui.chatClose}
              >
                ✕
              </button>
            </div>
          </div>

          <div className="px-3 py-2 bg-warn-bg border-b border-warn-fg/30 text-[11px] text-warn-fg/90 leading-tight">
            ⚠️ {dict.ui.chatNotice}
          </div>

          <div className="p-3 flex-1 overflow-y-auto space-y-2 min-h-24 max-h-[300px] text-xs">
            {messages.length === 0 ? (
              <p className="text-ink-muted text-center py-6 italic">{dict.ui.chatEmpty}</p>
            ) : (
              messages.map((m, idx) => (
                <div key={idx} className={`flex ${m.sender === "user" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] rounded-xl px-3 py-2 ${
                      m.sender === "user"
                        ? "bg-terracotta text-cream rounded-ee-none"
                        : "bg-paper-2 text-ink rounded-es-none border border-line"
                    }`}
                  >
                    <p>{m.text}</p>
                    {m.dishes && m.dishes.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {m.dishes.map((d) => (
                          // Every figure on the card is the server's, never the model's text.
                          <div
                            key={d.id}
                            role="group"
                            aria-label={d.name}
                            className="rounded-lg border border-line bg-card px-2.5 py-2"
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-semibold text-ink">{d.name}</span>
                              <span className="shrink-0 text-ink">{d.price}</span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                              {d.signature && (
                                <span className="rounded-full border border-terracotta px-1.5 text-terracotta">
                                  {dict.ui.waiterTopPick}
                                </span>
                              )}
                              {d.serves && <span>{dict.dish.serves.replace("{n}", () => d.serves!)}</span>}
                            </div>
                            {(onSeeDish || onAddDish) && (
                              <div className="mt-1.5 flex gap-1.5">
                                {onSeeDish && (
                                  <button
                                    type="button"
                                    onClick={() => onSeeDish(d.id)}
                                    className="min-h-9 flex-1 rounded-full border border-terracotta px-2.5 py-1 text-[11px] font-medium text-terracotta hover:bg-terracotta hover:text-cream"
                                  >
                                    {dict.ui.waiterSeeDish.replace("{dish}", () => d.name)}
                                  </button>
                                )}
                                {onAddDish && (
                                  <button
                                    type="button"
                                    onClick={() => onAddDish(d.id)}
                                    className="min-h-9 flex-1 rounded-full bg-terracotta px-2.5 py-1 text-[11px] font-medium text-cream hover:bg-terracotta-strong"
                                  >
                                    {dict.ui.addDish.replace("{name}", () => d.name)}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {m.noVoice && <p className="mt-1 text-[10px] text-ink-muted">{dict.ui.waiterNoVoice}</p>}
                  </div>
                </div>
              ))
            )}
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-paper-2 text-ink-muted rounded-xl px-3 py-2 text-xs">{dict.ui.chatThinking}</div>
              </div>
            )}
          </div>

          {canListen && (
            <div className="border-t border-line bg-card px-3 pt-3 pb-1 flex flex-col items-center gap-1.5 text-center">
              <button
                type="button"
                onClick={toggleMic}
                disabled={isLoading && !listening}
                aria-pressed={listening}
                aria-label={listening ? dict.ui.waiterStopListening : dict.ui.waiterMic}
                className={`flex h-14 w-14 items-center justify-center rounded-full bg-terracotta text-cream shadow-lg disabled:opacity-50 ${
                  listening ? "ring-4 ring-terracotta/40 animate-pulse motion-reduce:animate-none" : "hover:bg-terracotta-strong"
                }`}
              >
                <svg aria-hidden="true" className="h-6 w-6 fill-current" viewBox="0 0 24 24">
                  <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
                </svg>
              </button>
              <p aria-live="polite" className="min-h-4 text-xs text-ink">
                {listening ? heard || dict.ui.waiterListening : speechNote ?? ""}
              </p>
              <p className="text-[10px] leading-tight text-ink-muted">{dict.ui.waiterSpeechNote}</p>
            </div>
          )}

          <form onSubmit={handleSend} className="p-2 border-t border-line flex gap-1.5 bg-card">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={dict.ui.chatPlaceholder}
              maxLength={500}
              className="flex-1 bg-paper border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:border-terracotta placeholder:text-ink-muted"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="px-3 py-1.5 rounded-lg bg-terracotta hover:bg-terracotta-strong disabled:opacity-50 text-cream text-xs font-medium"
            >
              {dict.ui.chatSend}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
```

Changes from the old panel worth knowing:
- The bubble corners `rounded-br-none` / `rounded-bl-none` became the logical `rounded-ee-none` / `rounded-es-none`, so the tails flip on right-to-left pages.
- The panel's max height moved from `calc(100dvh-18rem)` to `calc(100dvh-14rem)` to make room for the mic.
- Task 13 re-runs `self-service.spec.ts` and `urdu.spec.ts`, which assert that the chat fits the screen. If they fail, restore `18rem` and change the mic block's `pt-3` to `pt-2`.

- [ ] **Step 5: Give the menu's panel the dish sheet and the "+" behaviour**

In `apps/guest-web/src/app/[lang]/menu/page.tsx`, replace `<ChatPanel locale={lang} docked />` with the code below. "Add" reuses the menu row's own rule (around line 575): `needsPage(item) ? setDishOpen(item) : handleAddToCart(item)`. A dish with a size or a required choice opens its sheet, so sizes, choices and the allergen acknowledgement work exactly as from the menu. A dish no longer on the menu, or unavailable, does nothing; the server only sends available dishes, so this case means the menu changed since the reply.

```tsx
            <ChatPanel
              locale={lang}
              docked
              onSeeDish={(id) => {
                const dish = menu?.items.find((i) => i.id === id);
                if (dish) setDishOpen(dish);
              }}
              onAddDish={(id) => {
                // Same availability test as the menu row (`item.available !== false`).
                const dish = menu?.items.find((i) => i.id === id && i.available !== false);
                if (!dish) return;
                if (needsPage(dish)) setDishOpen(dish);
                else handleAddToCart(dish);
              }}
            />
```

The orders page keeps `<ChatPanel locale={lang} />`, which shows the cards without buttons.

- [ ] **Step 6: Run the guest tests**

Run: `pnpm --filter guest-web exec vitest run`
Expected: PASS. This run includes:
- the new panel tests;
- the i18n completeness test: every new `ui.waiter*` key exists in en, ur and ar, the `{dish}` placeholder is kept, and no string says "mise";
- `languages.test.ts`.

- [ ] **Step 7: Commit**

```bash
git add apps/guest-web/src/i18n apps/guest-web/src/components/chat-panel.tsx apps/guest-web/src/components/chat-panel.test.tsx "apps/guest-web/src/app/[lang]/menu/page.tsx"
git commit -m "feat(guest): talk to the waiter — mic in the page language, spoken replies, dish cards"
```

---

### Task 13: Browser tests with stubbed speech

**Files:**
- Create: `e2e/voice-waiter.spec.ts`

- [ ] **Step 1: Check three facts the test depends on**

- **Tikka's first featured dish.** Run `grep -n '"featured": true' -B30 data/seed/tikka_town.json | grep '"key"' | head -1`. The mock picks the first featured dish in `sort_order`, which at planning time was `lamb_chops` ("Lamb Chops").
- **Noor's venue name.** Run `grep -m1 '"name"' data/seed/noor_and_zaatar.json`. At planning time it was "Noor & Za'atar".
- **The dish sheet's heading.** Check whether the title is a heading: `grep -n "title" packages/ui/src/*heet*`. If it isn't, use `expect(page.getByRole("dialog")).toContainText(name)` in place of the heading checks.

- [ ] **Step 2: Write the browser tests**

```ts
import { expect, test, type Page } from "@playwright/test";
import { NOOR, TIKKA, clearDemoLimits, openTable, openTableMenu, venueTables } from "./helpers";

// Speech is stubbed: the fake recogniser "hears" window.__say; the fake synthesiser records
// what was spoken in window.__spoken. The mock model answers from the facts the API sent.
type Box = Record<string, unknown>;

async function fakeSpeech(page: Page, withRecognition = true) {
  await page.addInitScript((withRec: boolean) => {
    const w = window as unknown as Record<string, unknown>;
    w.__spoken = [];
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [
          { lang: "en-GB", name: "Fake UK" },
          { lang: "ar-AE", name: "Fake UAE" },
        ],
        speak: (u: { text: string }) => (w.__spoken as string[]).push(u.text),
        cancel: () => {},
      },
    });
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        w.__lang = this.lang;
        setTimeout(() => {
          const said = String(w.__say ?? "");
          this.onresult?.({ results: [Object.assign([{ transcript: said }], { isFinal: true })] });
          this.onend?.();
        }, 50);
      }
      stop() {}
      abort() {}
    }
    const value = withRec ? FakeRecognition : undefined;
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value });
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value });
  }, withRecognition);
}

async function seatAndOpen(page: Page, slug: string, lang: "en" | "ar" = "en") {
  const table = Object.values(await venueTables(slug)).find((t) => t.kind !== "counter")!;
  await openTable(slug, table.label);
  await openTableMenu(page, table.qr_token, lang);
}

const say = (page: Page, text: string) => page.evaluate((t) => ((window as unknown as Box).__say = t), text);
const read = (page: Page, key: string) => page.evaluate((k) => (window as unknown as Box)[k], key);

test.beforeEach(() => clearDemoLimits());

test("Tikka Town: ask by voice, hear the answer, open the dish", async ({ page }) => {
  await fakeSpeech(page);
  await seatAndOpen(page, TIKKA);
  await say(page, "what's your best dish");
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await page.getByRole("button", { name: "Talk to your waiter" }).click();

  await expect(page.getByText("what's your best dish")).toBeVisible();
  await expect(page.getByText("Our Lamb Chops is the kitchen's signature.")).toBeVisible();
  expect(await read(page, "__lang")).toBe("en-GB");
  await expect.poll(() => read(page, "__spoken")).toEqual(["Our Lamb Chops is the kitchen's signature."]);

  const card = page.getByRole("group", { name: "Lamb Chops" });
  await expect(card).toContainText("£15.95"); // the seed price, from the server, not the model
  await expect(card).toContainText("Top pick");

  await page.getByRole("button", { name: "See Lamb Chops" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Lamb Chops" })).toBeVisible();
});

test("Add on a dish card behaves like the menu's +", async ({ page }) => {
  await fakeSpeech(page, false);
  await seatAndOpen(page, TIKKA);
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await page.getByPlaceholder(/Ask about dishes/).fill("what's your best dish");
  await page.getByRole("button", { name: "Send" }).click();
  // Lamb Chops has a required spice choice with no default, so Add opens its sheet (needsPage).
  await page.getByRole("button", { name: "Add Lamb Chops" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Lamb Chops" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^View order/ })).toHaveCount(0); // nothing added yet
});

test("Noor & Za'atar: Arabic, right to left, by voice", async ({ page }) => {
  await fakeSpeech(page);
  await seatAndOpen(page, NOOR, "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await say(page, "ما هو أفضل طبق؟");
  await page.getByRole("button", { name: "اسأل Noor & Za'atar" }).click();
  await page.getByRole("button", { name: "تحدّث مع النادل" }).click();

  await expect(page.getByText(/^طبقنا المميز هو /)).toBeVisible();
  expect(await read(page, "__lang")).toBe("ar-AE");
  const see = page.getByRole("button", { name: /^عرض / }).first();
  const dish = (await see.innerText()).replace(/^عرض /, "");
  await see.click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: dish })).toBeVisible();
});

test("without speech support the waiter is typed", async ({ page }) => {
  await fakeSpeech(page, false);
  await seatAndOpen(page, TIKKA);
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await expect(page.getByRole("button", { name: "Talk to your waiter" })).toHaveCount(0);
  await page.getByPlaceholder(/Ask about dishes/).fill("how many people does it serve?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^The Lamb Chops serves \d/)).toBeVisible();
});

test("an allergy question gets the fixed staff answer", async ({ page }) => {
  await fakeSpeech(page, false);
  await seatAndOpen(page, TIKKA);
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await page.getByPlaceholder(/Ask about dishes/).fill("Are the Lamb Chops safe for a nut allergy?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^I can't confirm a dish is safe for an allergy\. Lamb Chops/)).toBeVisible();
});
```

- [ ] **Step 3: Run the stack and the new tests**

```bash
LLM_PROVIDER=mock DEMO_MODE=true docker compose up -d --build
pnpm exec playwright test e2e/voice-waiter.spec.ts
```

Expected: 5 passed.

- [ ] **Step 4: Run the specs the panel change can affect**

Run: `pnpm exec playwright test e2e/self-service.spec.ts e2e/urdu.spec.ts e2e/one-venue.spec.ts`
Expected: PASS. Three things are being checked:
- the chat panel still fits a 320 px screen;
- the one-venue walk, with the panel open, names no other venue;
- no page names Mise.

If a fit assertion fails, apply the fallback in Task 12 Step 4 and run again.

- [ ] **Step 5: Commit**

```bash
git add e2e/voice-waiter.spec.ts
git commit -m "test(e2e): voice waiter at Tikka Town and Noor & Za'atar with stubbed speech"
```

---

### Task 14: Docs and full verification

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Document what is built**

Find the README text about the guest assistant with `grep -n -i "assistant\|chat" README.md`. Replace that description with the paragraphs below, keeping the surrounding heading style. If the README says the assistant answers in English only, delete that sentence.

```markdown
**Voice waiter.** On the menu, "Ask {venue}" opens the venue's waiter. Guests tap the mic and
ask in the page language (English, Urdu or Arabic), or type. The answer is read aloud with a
dish card for each dish it names: price and serving size from the menu data, "Top pick" on the
kitchen's signature dishes, a "See" button for the dish sheet and an "Add" button that works like
the menu's "+". The waiter itself never changes the cart; only the guest's tap does.

The server builds every fact the model sees:
- dish names, and prices in the venue's currency;
- serving sizes, which owners edit on the menu screen;
- the featured dishes, and the three most ordered dishes of the last 30 days.

Code replaces the model's reply in two cases. An allergy question gets fixed text that tells
the guest to check with staff. A reply with any number the server did not supply gets a
code-built answer instead. The code-built answer also covers model failures and hitting the
request limits. No guest allergens, preferences, session or table reach the model.

Speech uses the browser's Web Speech API, which has limits:
- Chrome sends the audio to Google to recognise it.
- Firefox cannot listen, so guests type instead.
- Phones rarely have an Urdu voice. The reply then shows as text with "Voice not available on
  this phone".

Audio is never sent to or stored by Mise.
```

- [ ] **Step 2: Run the full CI recipe**

```bash
uv run --project services/api ruff check services/ scripts/
uv run --project services/api ruff format --check services/ scripts/
pnpm -r lint
docker compose build api-test && docker compose run --rm api-test
pnpm -r test
bash scripts/check_branding.sh
```

Expected: every command exits 0.

- [ ] **Step 3: Run Phase 1 verification on a fresh stack**

Run: `LLM_PROVIDER=mock DEMO_MODE=true bash scripts/verify_phase1.sh`
Expected: the script ends with success.

- [ ] **Step 4: Run every browser test**

Run: `LLM_PROVIDER=mock DEMO_MODE=true docker compose up -d --build && pnpm exec playwright test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: voice waiter — what it knows, what code checks, browser speech limits"
```

---

## Self-review

**Spec coverage:**

| Spec item | Where it is done |
|---|---|
| Answer and suggest; the guest adds by tapping | Task 7 (card fields from facts), Task 12 (dish card: See opens `DishSheet` via `setDishOpen`; Add reuses `needsPage` / `handleAddToCart`), Task 13 (browser check) |
| The venue's languages | Tasks 7 (prompt language and names), 11 (speech language) and 12 (strings) |
| Tap per question | Task 12: `continuous = false`; a second tap stops |
| Browser speech, free | Tasks 11 and 12; the README states the limits in Task 14 |
| Serving-size data, seed and owner edit | Tasks 1–4; guest display in Task 9 |
| Best sellers, no counts to the model | Task 6 |
| Facts list contents and the `€` fix | Task 6 |
| Fixed system prompt; the guest's words only as the user message | Task 7 |
| Model JSON and the server checks, in order | Task 7 |
| Code-built answer | Task 7 |
| Mock replies | Task 8 |
| Voice screen: fallbacks, privacy line, RTL, 320 px, reduced motion, dictionary keys | Tasks 12 and 13 |
| Tests: pytest, Vitest, Playwright, CI and verify-f | Tasks 1–14 |

**Names checked across tasks:**
- Server: `waiter_facts`, `serves_text`, `most_ordered_ids`, `code_answer`, `safety_answer`, `handle_guest_chat(inference, db, session, message)`, `WaiterAnswer`, `WaiterModelResult`, `WaiterDish`, `ChatMessageResponse{reply, dishes, source}`.
- Shared text helpers: `say`, `separator` and `allergen_list` (`waiter_text.py`).
- Guest web: `speechLang`, `recognitionCtor`, `pickVoice`, `transcriptOf`, `readSpeakOn`, `writeSpeakOn`, `servesFigure`.
- The facts marker `"Menu facts (JSON):"` is identical in Task 7's prompt, Task 7's tests and Task 8's mock.
