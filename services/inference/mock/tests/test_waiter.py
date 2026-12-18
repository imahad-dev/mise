"""The waiter branch of the mock, through the HTTP handler."""

import json

import pytest
from fastapi.testclient import TestClient

from src import handlers
from src.canned import DAILY_BRIEF, GUEST_CHAT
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
