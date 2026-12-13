"""The waiter branch of the mock, through the HTTP handler."""

import json

import pytest
from fastapi.testclient import TestClient

from src import handlers
from src.canned import DAILY_BRIEF, GUEST_CHAT, waiter_reply
from src.main import app

FACTS = [
    {
        "id": "d1",
        "name": "Lamb Chops",
        "description": "slow cooked in Urdu style",
        "signature": True,
        "serves": "2",
        "sizes": [],
    }
]


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(handlers, "MOCK_LATENCY_MS", 0)
    return TestClient(app)


def ask(client, system, user):
    body = {
        "model": "mock-llm",
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    r = client.post("/v1/chat/completions", json=body)
    assert r.status_code == 200
    return json.loads(r.json()["choices"][0]["message"]["content"])


def prompt(facts, lang="English"):
    return f"You are the waiter at X. Reply in {lang}.\nMenu facts (JSON):\n{json.dumps(facts)}"


def test_waiter_prompt_gets_waiter_json(client):
    out = ask(client, prompt(FACTS), "best dish?")
    assert out == {
        "reply": "Our Lamb Chops is the kitchen's signature.",
        "dish_ids": ["d1"],
        "topic": "menu",
    }
    assert ask(client, prompt(FACTS), "how many people?")["reply"] == "The Lamb Chops serves 2."


def test_urdu_says_one_person_in_the_singular(client):
    one = [{**FACTS[0], "serves": "1"}]
    assert (
        ask(client, prompt(one, "Urdu"), "کتنے لوگ؟")["reply"] == "Lamb Chops 1 فرد کے لیے کافی ہے۔"
    )
    assert (
        ask(client, prompt(FACTS, "Urdu"), "کتنے لوگ؟")["reply"]
        == "Lamb Chops 2 افراد کے لیے کافی ہے۔"
    )


def test_dish_text_cannot_switch_language(client):
    assert ask(client, prompt(FACTS), "best dish?")["reply"].startswith("Our ")
    assert ask(client, prompt(FACTS, "Urdu"), "best?")["reply"].startswith("ہماری")


@pytest.mark.parametrize("tail", ["not json", '{"a": 1}', "[1]", '[{"name": "x"}]', "[]"])
def test_bad_facts_do_not_fail(client, tail):
    system = "You are the waiter in English.\nMenu facts (JSON):\n" + tail
    out = ask(client, system, "best dish?")
    assert out == {"reply": "Please ask a member of staff.", "dish_ids": [], "topic": "other"}


def test_other_prompts_route_as_before(client):
    assert ask(client, "You are a helpful assistant.", "please recommend a dish") == GUEST_CHAT
    assert ask(client, "You write the owner's daily summary.", "daily brief") == DAILY_BRIEF


SPICY = [
    {
        "id": "a",
        "name": "Lamb Chops",
        "serves": "1",
        "sizes": [],
        "signature": True,
        "spice": "mild",
        "price": "£14.50",
    },
    {
        "id": "b",
        "name": "Lamb Karahi",
        "serves": "1",
        "sizes": [],
        "signature": False,
        "spice": "hot",
        "price": "£12.00",
    },
]


def _system(lang="English", group=None):
    plan = f"Group plan (JSON): {json.dumps(group, ensure_ascii=False)}\n" if group else ""
    return {
        "role": "system",
        "content": f"You are the waiter. Answer in {lang}, warmly.\n{plan}"
        f"Menu facts (JSON):\n{json.dumps(SPICY, ensure_ascii=False)}",
    }


def test_spice_of_the_named_dish():
    out = waiter_reply([_system(), {"role": "user", "content": "is the Lamb Karahi spicy?"}])
    assert (out["reply"], out["dish_ids"]) == ("Lamb Karahi is hot.", ["b"])


def test_hot_drinks_is_not_a_spice_question():
    out = waiter_reply([_system(), {"role": "user", "content": "any hot drinks?"}])
    assert out["reply"] != "Lamb Chops is mildly spicy."


def test_it_means_the_dish_in_the_last_answer():
    out = waiter_reply(
        [
            _system(),
            {"role": "user", "content": "anything with lamb?"},
            {"role": "assistant", "content": "Try our Lamb Karahi."},
            {"role": "user", "content": "is it spicy?"},
        ]
    )
    assert out["reply"] == "Lamb Karahi is hot."


def test_group_plan_is_repeated_with_its_quantities():
    group = {
        "party": 3,
        "dishes": [
            {"id": "a", "name": "Lamb Chops", "qty": 2},
            {"id": "b", "name": "Lamb Karahi", "qty": 1},
        ],
    }
    out = waiter_reply([_system(group=group), {"role": "user", "content": "we are 3"}])
    assert out["reply"] == "For 3 people: 2 × Lamb Chops, 1 × Lamb Karahi."
    assert out["dish_ids"] == ["a", "b"]


def test_urdu_group_and_spice():
    group = {"party": 4, "dishes": [{"id": "a", "name": "Lamb Chops", "qty": 4}]}
    out = waiter_reply([_system("Urdu", group), {"role": "user", "content": "ہم 4 افراد ہیں"}])
    assert out["reply"] == "4 افراد کے لیے: 4 × Lamb Chops۔"
    out = waiter_reply([_system("Urdu"), {"role": "user", "content": "کیا یہ تیکھا ہے؟"}])
    assert out["reply"] == "Lamb Chops ہلکا تیکھا ہے۔"
