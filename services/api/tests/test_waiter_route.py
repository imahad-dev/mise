"""The waiter route: facts in, checked answer out; the model never has the last word (spec)."""

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select
from tests.helpers import open_table

from src.auth import GUEST_COOKIE_NAME, sign_value
from src.main import app
from src.models.audit import AuditLog
from src.models.bill import Bill
from src.models.dining_table import DiningTable
from src.models.menu import MenuChoice, MenuChoiceGroup, MenuItem, MenuTranslation
from src.models.order import Order
from src.models.restaurant import Restaurant
from src.models.session import GuestSession
from src.models.sitting import TableSitting
from src.services import guest_chat

TIKKA = ("data/seed/tikka_town.json", "tikka-town")
NOOR = ("data/seed/noor_and_zaatar.json", "noor-and-zaatar")
ANGEETHI = ("data/seed/angeethi_house.json", "angeethi-house")
# Lamb Chops has a Spice pick group, so the guest chooses the heat.
CHOOSE = "Lamb Chops: you choose how spicy — Mild, Medium, Hot."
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
    store: dict[str, list[dict]] = {}

    async def load(sid):
        return store.get(sid, [])

    async def keep(sid, exchange):
        store[sid] = [*store.get(sid, []), exchange][-3:]

    monkeypatch.setattr(guest_chat, "load_history", load)
    monkeypatch.setattr(guest_chat, "remember", keep)
    return store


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
    # An ordinary table: a counter never has a sitting.
    table = (
        await db_session.scalars(
            select(DiningTable)
            .where(DiningTable.restaurant_id == r.id, DiningTable.kind == "table")
            .order_by(DiningTable.label)
        )
    ).first()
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
        return {
            "reply": f"Our {d['name']} is {d['price']}.",
            "dish_ids": [d["id"]],
            "topic": "menu",
        }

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
                "serves": d["serves"]
                or next((s["serves"] for s in d["sizes"] if s["serves"]), None),
                "signature": True,
            }
        ],
        "source": "model",
    }
    assert d["price"].startswith("£")


async def test_invented_number_gets_the_code_answer(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    model(
        FakeModel(
            {"reply": "Our lamb chops feed 4321 people for £3.", "dish_ids": [], "topic": "menu"}
        )
    )
    out = await _ask(client, "what's your best dish")
    assert out["source"] == "code"
    assert "4321 people" not in out["reply"]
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


async def _karahi(db_session, verified):
    item = (
        await db_session.execute(
            select(MenuItem)
            .join(MenuTranslation)
            .where(MenuTranslation.name == "Chicken Karahi", MenuTranslation.language == "en")
        )
    ).scalar_one()
    item.allergen_verified = verified
    await db_session.flush()


async def test_allergy_text_names_the_dish_and_its_data_allergens(client, db_session, model):
    await _guest(client, db_session, *ANGEETHI)
    await _karahi(db_session, True)
    model(FakeModel(None))
    out = await _ask(client, "Is the Chicken Karahi safe for a nut allergy?")
    assert out["reply"].startswith(
        "I can't confirm a dish is safe for an allergy. Chicken Karahi lists"
    )
    assert out["dishes"][0]["name"] == "Chicken Karahi"


async def test_unverified_dish_is_not_said_to_list_nothing(client, db_session, model):
    await _guest(client, db_session, *ANGEETHI)
    await _karahi(db_session, False)
    model(FakeModel(None))
    out = await _ask(client, "Is the Chicken Karahi safe for a nut allergy?")
    assert out["reply"] == (
        "I can't confirm a dish is safe for an allergy. "
        "Chicken Karahi's allergens haven't been confirmed by the venue. Please check with staff."
    )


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
    for secret in (
        str(s.id),
        str(table.id),
        table.qr_token,
        "allergens_to_avoid",
        "dietary_preferences",
    ):
        assert secret not in sent
    assert fake.calls[0][-1] == {"role": "user", "content": "hello"}
    assert "€" not in sent


async def test_arabic_session_gets_arabic_names_and_reply_language(client, db_session, model):
    await _guest(client, db_session, *NOOR, language="ar")
    fake = model(FakeModel({"reply": "أهلًا.", "dish_ids": [], "topic": "other"}))
    await _ask(client, "مرحبا")
    names = [f["name"] for f in _facts(fake.calls[0])]
    assert any("؀" <= ch <= "ۿ" for n in names for ch in n)
    assert "in Arabic" in fake.calls[0][0]["content"]


@pytest.mark.parametrize(
    "error",
    [
        RuntimeError("model down"),
        HTTPException(status_code=503, detail={"error": "ai_unavailable"}),
    ],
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


async def test_model_reply_claiming_an_allergen_status_is_replaced(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel({"reply": "The Lamb Chops are nut-free.", "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "anything good with lamb?")
    assert out["source"] == "code" and out["reply"].startswith("I can't confirm")


@pytest.mark.parametrize(
    "reply",
    [
        "It serves four.",
        "یہ چار افراد کے لیے ہے",
        "يكفي ثلاثة أشخاص.",
        "It serves ٢.",
    ],
)
async def test_spelled_out_or_non_latin_numbers_get_the_code_answer(
    client, db_session, model, reply
):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel({"reply": reply, "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "what's your best dish")
    assert out["source"] == "code" and out["reply"].startswith("The kitchen's signature:")


async def test_someone_and_phone_are_not_numbers(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    model(FakeModel({"reply": "Ask someone or phone us.", "dish_ids": [], "topic": "other"}))
    out = await _ask(client, "how do I book")
    assert out["source"] == "model"


async def test_follow_up_spice_question_means_the_dish_just_discussed(client, db_session):
    await _guest(client, db_session, *TIKKA)  # no model client: code answers
    first = await _ask(client, "what's your best dish")
    assert first["dishes"][0]["name"] == "Lamb Chops"
    out = await _ask(client, "is it spicy?")
    assert (out["reply"], out["source"]) == (CHOOSE, "code")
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
            .where(MenuItem.restaurant_id == r.id, MenuTranslation.name == "Bombay Potatoes")
        )
    ).scalar_one()
    item.spice_level = None
    await db_session.flush()
    out = await _ask(client, "are the Bombay Potatoes spicy?")
    assert out["reply"] == (
        "The venue hasn't said how spicy Bombay Potatoes is — please ask a member of staff."
    )


async def test_group_plan_from_code_without_a_model(client, db_session):
    await _guest(client, db_session, *TIKKA)
    out = await _ask(client, "we are 4 people, what should we order?")
    assert out["reply"].startswith("For 4 people: ")
    assert out["source"] == "code"
    assert " × " in out["reply"]  # noqa: RUF001
    assert 1 <= len(out["dishes"]) <= 3


def _plan(messages) -> dict:
    return json.loads(messages[0]["content"].split("Group plan (JSON): ", 1)[1].split("\n")[0])


async def test_group_plan_reaches_the_model_and_its_quantities_are_grounded(
    client, db_session, model
):
    await _guest(client, db_session, *TIKKA)

    def reply(messages):
        plan = _plan(messages)
        dishes = ", ".join(f"{d['qty']} × {d['name']}" for d in plan["dishes"])  # noqa: RUF001
        return {
            "reply": f"For {plan['party']} of you: {dishes}.",
            "dish_ids": [d["id"] for d in plan["dishes"]],
            "topic": "menu",
        }

    fake = model(FakeModel(reply))
    out = await _ask(client, "we are 5")
    assert out["source"] == "model"
    assert [d["id"] for d in out["dishes"]] == [d["id"] for d in _plan(fake.calls[0])["dishes"]]


async def test_invented_quantity_in_a_group_reply_gets_the_code_plan(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    bad = "For 5 of you: 17 × Lamb Chops."  # noqa: RUF001
    model(FakeModel({"reply": bad, "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "we are 5")
    assert out["source"] == "code"
    assert out["reply"].startswith("For 5 people: ")


async def test_a_question_naming_a_dish_is_not_a_group_question(client, db_session):
    await _guest(client, db_session, *TIKKA)
    out = await _ask(client, "does the Lamb Chops serve 2 people?")
    assert not out["reply"].startswith("For 2 people")


async def test_earlier_turns_reach_the_model_but_never_allergy_turns(
    client, db_session, model, quiet
):
    _, s, _ = await _guest(client, db_session, *TIKKA)
    fake = model(FakeModel({"reply": "Lamb Chops.", "dish_ids": [], "topic": "menu"}))
    first = await _ask(client, "does the lamb chops have nuts?")  # code, never the model
    await _ask(client, "what's your best dish")
    await _ask(client, "and something else?")
    assert quiet[str(s.id)][0] == {
        "q": "",
        "a": "",
        "ids": [first["dishes"][0]["id"]],
        "safety": True,
        "private": False,
    }
    assert len(fake.calls) == 2  # the allergy question itself never reached the model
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


def test_group_text_names_the_size_a_quantity_counts():
    karahi = {
        "name": "Chicken Karahi",
        "price": "Rs 600",  # the dish's own price is the first size's, which has no figure
        "serves": None,
        "sizes": [
            {"label": "Mini", "price": "Rs 600", "serves": None},
            {"label": "½ kg", "price": "Rs 1,100", "serves": "2"},
        ],
    }
    assert guest_chat.group_text([(karahi, 2)], 4, "en") == (
        "For 4 people: 2 × Chicken Karahi ½ kg (Rs 1,100, serves 2)."  # noqa: RUF001
    )


async def test_group_reply_is_grounded_on_the_plan_alone(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    # 3 is on the menu (£2.95 rounds to it) but is no quantity, price or size in the plan.
    bad = "For 5 of you: 3 × Lamb Chops."  # noqa: RUF001
    model(FakeModel({"reply": bad, "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "we are 5")
    assert out["source"] == "code"
    assert out["reply"].startswith("For 5 people: ")


async def test_group_question_without_a_plan_never_reaches_the_model(
    client, db_session, model, monkeypatch
):
    await _guest(client, db_session, *TIKKA)
    monkeypatch.setattr(guest_chat, "plan_for_group", lambda *_, **__: [])
    bad = "For 5 of you: 2 × Lamb Chops."  # noqa: RUF001
    fake = model(FakeModel({"reply": bad, "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "we are 5")
    assert (out["reply"], out["source"]) == (guest_chat.say("en", "group_none"), "code")
    assert fake.calls == []


async def test_is_it_mild_means_the_dish_just_discussed(client, db_session):
    await _guest(client, db_session, *TIKKA)
    await _ask(client, "what's your best dish")
    out = await _ask(client, "is it mild?")
    assert out["reply"] == CHOOSE


async def test_an_allergy_turn_still_resolves_it(client, db_session):
    await _guest(client, db_session, *TIKKA)
    await _ask(client, "does the lamb chops have nuts?")
    out = await _ask(client, "is it spicy?")
    assert out["reply"] == CHOOSE


HOT = {"reply": "Lamb Chops is hot.", "dish_ids": [], "topic": "menu"}


async def test_spice_of_a_named_dish_comes_from_data_not_the_model(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    fake = model(FakeModel(HOT))
    out = await _ask(client, "are the Bombay Potatoes spicy?")
    assert (out["reply"], out["source"]) == ("Bombay Potatoes is medium spicy.", "code")
    assert fake.calls == []


async def test_a_dish_with_a_spice_choice_names_the_choices(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    fake = model(FakeModel(HOT))
    out = await _ask(client, "is the Lamb Chops spicy?")
    assert (out["reply"], out["source"]) == (CHOOSE, "code")
    assert fake.calls == []


async def test_mild_list_comes_from_data_not_the_model(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    fake = model(FakeModel(HOT))
    out = await _ask(client, "anything not spicy?")
    assert out["reply"].startswith("Not spicy or mild:") and out["source"] == "code"
    assert fake.calls == []


async def test_spice_question_without_a_dish_still_reaches_the_model(client, db_session, model):
    await _guest(client, db_session, *TIKKA)
    fake = model(FakeModel(HOT))
    await _ask(client, "how spicy is your food?")
    assert len(fake.calls) == 1


NO_MODEL = AssertionError("model must not be called")
ASK_STAFF = "Please ask a member of staff for the Wi-Fi."


async def _seat(db_session, table):
    db_session.add(TableSitting(table_id=table.id))
    await db_session.flush()


def _order(r, s, status, placed, bumped=None, bill=None, sitting=None):
    return Order(
        id=uuid.uuid4(),
        guest_session_id=s.id,
        restaurant_id=r.id,
        status=status,
        total=0,
        idempotency_key=uuid.uuid4().hex,
        payload_hash="x",
        placed_at=placed,
        bumped_at=bumped,
        bill_id=bill.id if bill else None,
        sitting_id=sitting.id if sitting else None,
    )


def _approved(r, order, at):
    return AuditLog(
        restaurant_id=r.id,
        event_type="order_approved",
        actor="test",
        payload={"order_id": str(order.id)},
        created_at=at,
    )


async def test_wifi_for_a_seated_guest_never_reaches_the_model(
    client, db_session, model, quiet, caplog
):
    caplog.set_level("DEBUG", logger="src")
    r, s, table = await _guest(client, db_session, *ANGEETHI)
    await _seat(db_session, table)
    fake = model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "what's the wifi password?")
    assert out["reply"] == f"Wi-Fi: {r.wifi_name} · password: {r.wifi_password}"
    assert out["source"] == "code"
    assert fake.calls == []
    # The password is not kept where a later model call could read it, nor logged.
    kept = quiet[str(s.id)][-1]
    assert kept["private"] is True and kept["q"] == "" and kept["a"] == ""
    assert r.wifi_password not in caplog.text


async def test_wifi_refused_when_the_table_is_not_open(client, db_session, model):
    await _guest(client, db_session, *ANGEETHI)
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "wifi?")
    assert out["reply"] == ASK_STAFF


async def test_wifi_refused_to_a_phone_from_the_previous_party(client, db_session, model):
    _, _, table = await _guest(client, db_session, *ANGEETHI)
    table.reset_at = datetime.now(UTC) + timedelta(seconds=1)  # after this phone scanned
    await _seat(db_session, table)  # the next party's sitting
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "wifi?")
    assert out["reply"] == ASK_STAFF


async def test_wifi_at_a_table_with_a_code_needs_the_code_entered(client, db_session, model):
    r, s, table = await _guest(client, db_session, *ANGEETHI)
    sitting = await open_table(db_session, table.id, code="4821")
    model(FakeModel(error=NO_MODEL))
    assert (await _ask(client, "wifi?"))["reply"] == ASK_STAFF
    s.sitting_id = sitting.id  # as create_order binds the phone once its code is right
    await db_session.flush()
    out = await _ask(client, "wifi?")
    assert out["reply"] == f"Wi-Fi: {r.wifi_name} · password: {r.wifi_password}"


async def test_wifi_refused_to_a_phone_bound_to_an_earlier_visit(client, db_session, model):
    _, s, table = await _guest(client, db_session, *ANGEETHI)
    earlier = TableSitting(
        table_id=table.id, closed_at=datetime.now(UTC), close_reason="staff_closed"
    )
    db_session.add(earlier)
    await db_session.flush()
    s.sitting_id = earlier.id
    await _seat(db_session, table)
    model(FakeModel(error=NO_MODEL))
    assert (await _ask(client, "wifi?"))["reply"] == ASK_STAFF


async def test_private_turns_are_not_sent_to_the_model(client, db_session, model):
    r, _, table = await _guest(client, db_session, *ANGEETHI)
    await _seat(db_session, table)
    fake = model(FakeModel({"reply": "Hello!", "dish_ids": [], "topic": "other"}))
    await _ask(client, "wifi?")
    await _ask(client, "hello")
    sent = fake.calls[-1]
    assert [m["role"] for m in sent] == ["system", "user"]  # no blank turn either
    assert r.wifi_password not in " ".join(m["content"] for m in sent)


async def test_ready_time_from_kitchen_history(client, db_session, model):
    r, s, _ = await _guest(client, db_session, *ANGEETHI)
    now = datetime.now(UTC)
    for i in range(10):  # history: 15 minutes placed-to-done
        old = now - timedelta(days=2, minutes=i)
        db_session.add(_order(r, s, "bumped", old, old + timedelta(minutes=15)))
    db_session.add(_order(r, s, "placed", now - timedelta(minutes=6, seconds=5)))
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "how long for my food?")
    assert out["reply"] == (
        "Your order went to the kitchen 6 min ago; it usually takes about 15 min."
    )


async def test_simulated_orders_give_no_usual_time(client, db_session, model):
    r, s, _ = await _guest(client, db_session, *ANGEETHI)
    now = datetime.now(UTC)
    for i in range(10):  # the simulator bumps every order after the same made-up time
        old = now - timedelta(days=2, minutes=i)
        done = _order(r, s, "bumped", old, old + timedelta(minutes=15))
        done.source = "simulated"
        db_session.add(done)
    db_session.add(_order(r, s, "placed", now - timedelta(minutes=6, seconds=5)))
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "how long for my food?")
    assert out["reply"] == "Your order went to the kitchen 6 min ago."


async def test_ready_time_counts_from_staff_approval(client, db_session, model):
    r, s, _ = await _guest(client, db_session, *ANGEETHI)
    now = datetime.now(UTC)
    for i in range(10):  # waited 20 minutes for staff, then 10 in the kitchen
        old = now - timedelta(days=2, minutes=i)
        done = _order(r, s, "bumped", old, old + timedelta(minutes=30))
        db_session.add_all([done, _approved(r, done, old + timedelta(minutes=20))])
    first = _order(r, s, "placed", now - timedelta(minutes=20))
    db_session.add_all([first, _approved(r, first, now - timedelta(minutes=6, seconds=5))])
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "how long for my food?")
    assert out["reply"] == (
        "Your order went to the kitchen 6 min ago; it usually takes about 10 min."
    )


@pytest.mark.parametrize(("pickup_no", "minutes"), [(1, 6), (None, 20)])
async def test_ready_time_counts_from_payment_only_for_a_counter_order(
    client, db_session, model, pickup_no, minutes
):
    r, s, _ = await _guest(client, db_session, *ANGEETHI)
    now = datetime.now(UTC)
    bill = Bill(
        id=uuid.uuid4(),
        restaurant_id=r.id,
        bill_no=1,
        pickup_no=pickup_no,
        pickup_day=now.date() if pickup_no else None,
        status="settled",
        payment_method="cash",
        total=0,
        settled_at=now - timedelta(minutes=6, seconds=5),
    )
    db_session.add(bill)
    await db_session.flush()
    db_session.add(_order(r, s, "placed", now - timedelta(minutes=20, seconds=5), bill=bill))
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "how long for my food?")
    assert out["reply"] == f"Your order went to the kitchen {minutes} min ago."


async def _phone(db_session, r, table):
    """Another scan of the same QR: every scan starts a new session."""
    s = GuestSession(
        restaurant_id=r.id,
        table_id=table.id,
        language="en",
        expires_at=datetime.now(UTC) + timedelta(hours=2),
    )
    db_session.add(s)
    await db_session.flush()
    return s


async def test_ready_counts_the_partys_orders_only(client, db_session, model):
    r, s, table = await _guest(client, db_session, *ANGEETHI)
    now = datetime.now(UTC)
    ended = now - timedelta(minutes=5)
    earlier = TableSitting(table_id=table.id, closed_at=ended, close_reason="settled")
    elsewhere = DiningTable(restaurant_id=r.id, label="Z9", kind="table", qr_token=uuid.uuid4().hex)
    db_session.add_all([earlier, elsewhere])
    await db_session.flush()
    sitting = await open_table(db_session, table.id)
    next_door = await open_table(db_session, elsewhere.id)
    friend = await _phone(db_session, r, table)
    voided = _order(r, s, "cancelled", now, sitting=sitting)
    voided.voided_at = now
    db_session.add_all(
        [
            voided,
            _order(r, friend, "placed", now - timedelta(minutes=50), sitting=earlier),
            _order(
                r,
                await _phone(db_session, r, elsewhere),
                "placed",
                now - timedelta(minutes=40),
                sitting=next_door,
            ),
        ]
    )
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    assert (await _ask(client, "is it ready?"))["reply"] == "You haven't ordered yet."
    # A friend's phone, or this one before it scanned again: the same party's order.
    placed = now - timedelta(minutes=6, seconds=5)
    db_session.add(_order(r, friend, "placed", placed, sitting=sitting))
    await db_session.flush()
    out = await _ask(client, "is it ready?")
    assert out["reply"] == "Your order went to the kitchen 6 min ago."


@pytest.mark.parametrize("who", ["counter", "no_code", "stale"])
async def test_ready_for_a_guest_not_seated_is_their_own_orders(client, db_session, model, who):
    r, s, table = await _guest(client, db_session, *ANGEETHI)
    now = datetime.now(UTC)
    sitting = None
    if who == "counter":
        table.kind = "counter"
    else:
        sitting = await open_table(db_session, table.id, code="4821" if who == "no_code" else None)
    if who == "stale":
        table.reset_at = now + timedelta(seconds=1)  # after this phone scanned
    other = await _phone(db_session, r, table)
    db_session.add(_order(r, other, "placed", now - timedelta(minutes=30), sitting=sitting))
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    assert (await _ask(client, "is it ready?"))["reply"] == "You haven't ordered yet."
    db_session.add(_order(r, s, "placed", now - timedelta(minutes=6, seconds=5)))
    await db_session.flush()
    out = await _ask(client, "is it ready?")
    assert out["reply"] == "Your order went to the kitchen 6 min ago."


@pytest.mark.parametrize(
    ("status", "reply"),
    [
        ("pending_approval", "Your first order is waiting for staff to approve it."),
        ("awaiting_payment", "Your order goes to the kitchen once staff confirm your payment."),
    ],
)
async def test_ready_before_the_kitchen_has_it(client, db_session, model, status, reply):
    r, s, _ = await _guest(client, db_session, *ANGEETHI)
    db_session.add(_order(r, s, status, datetime.now(UTC)))
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "is it ready?")
    assert out["reply"] == reply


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


async def test_sold_out_dish_whose_name_contains_an_available_one(client, db_session, model):
    r, *_ = await _guest(client, db_session, *ANGEETHI)
    await _sell_out(db_session, r, "Garlic Naan")
    model(FakeModel(error=NO_MODEL))
    out = await _ask(client, "do you have GARLIC naan?")
    assert out["reply"].startswith("Garlic Naan is sold out today.")


@pytest.mark.parametrize(
    ("gone", "question"),
    [
        ("Naan", "do you have garlic naan?"),  # the available, longer name is the one asked for
        ("Chicken Karahi", "chicken karahi or mutton karahi?"),
        ("Garlic Naan", "garlic naan or plain naan?"),
    ],
)
async def test_naming_an_available_dish_goes_on_to_the_model(
    client, db_session, model, gone, question
):
    r, *_ = await _guest(client, db_session, *ANGEETHI)
    await _sell_out(db_session, r, gone)
    fake = model(FakeModel({"reply": "Yes, we do.", "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, question)
    assert (out["reply"], len(fake.calls)) == ("Yes, we do.", 1)


async def test_how_long_a_dish_takes_is_a_menu_question(client, db_session, model):
    r, *_ = await _guest(client, db_session, *ANGEETHI)
    fake = model(FakeModel({"reply": "It is cooked fresh.", "dish_ids": [], "topic": "menu"}))
    out = await _ask(client, "how long does it take to cook the chicken karahi?")
    assert (out["source"], len(fake.calls)) == ("model", 1)
    # Sold out, it is still the dish they ask about.
    await _sell_out(db_session, r, "Chicken Karahi")
    out = await _ask(client, "how long does it take to cook the chicken karahi?")
    assert out["reply"].startswith("Chicken Karahi is sold out today.")
    # With "my" it is their own order, whatever dish they name.
    out = await _ask(client, "is my chicken karahi ready?")
    assert out["reply"] == "You haven't ordered yet."
    assert len(fake.calls) == 1


PLAIN_ALLERGY = "I can't confirm a dish is safe for an allergy. Please check with staff."


@pytest.mark.parametrize("gone", ["Chicken Karahi", "Garlic Naan"])  # "Naan" stays available
async def test_allergy_question_about_a_sold_out_dish_stays_safe(client, db_session, model, gone):
    r, *_ = await _guest(client, db_session, *ANGEETHI)
    await _sell_out(db_session, r, gone)
    model(FakeModel(error=NO_MODEL))
    earlier = await _ask(client, "does the mutton karahi have nuts?")
    assert [d["name"] for d in earlier["dishes"]] == ["Mutton Karahi"]
    # A follow-up that names no dish is still about that one.
    assert await _ask(client, "does it have nuts?") == earlier
    # Another dish's allergens must not answer for the sold-out one.
    out = await _ask(client, f"is {gone.lower()} nut free?")
    assert (out["reply"], out["dishes"]) == (PLAIN_ALLERGY, [])


async def test_dish_whose_required_choice_ran_out_counts_as_sold_out(client, db_session, model):
    r, *_ = await _guest(client, db_session, *TIKKA)
    # The dish itself stays available, but no spice level can be picked, so nobody can order it.
    choices = await db_session.execute(
        select(MenuChoice)
        .join(MenuChoiceGroup, MenuChoiceGroup.id == MenuChoice.group_id)
        .join(MenuTranslation, MenuTranslation.menu_item_id == MenuChoiceGroup.menu_item_id)
        .join(MenuItem, MenuItem.id == MenuChoiceGroup.menu_item_id)
        .where(
            MenuItem.restaurant_id == r.id,
            MenuTranslation.language == "en",
            MenuTranslation.name == "Lamb Chops",
            MenuChoiceGroup.min_select > 0,
        )
    )
    for choice in choices.scalars():
        choice.available = False
    await db_session.flush()
    model(FakeModel(error=NO_MODEL))
    earlier = await _ask(client, "does the chicken tikka have nuts?")
    assert [d["name"] for d in earlier["dishes"]] == ["Chicken Tikka"]
    out = await _ask(client, "are the lamb chops nut free?")
    assert (out["reply"], out["dishes"]) == (PLAIN_ALLERGY, [])
    out = await _ask(client, "do you have lamb chops?")
    assert out["reply"].startswith("Lamb Chops is sold out today.")
