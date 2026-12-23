"""The owner's reviews page: 30-day summary, disliked dishes, latest reviews (reviews spec)."""

from datetime import datetime, timedelta

from sqlalchemy import func, select
from tests.helpers import as_member
from tests.test_bills import _item, venue  # noqa: F401  (reuses the venue fixture)

from src.models.bill import Bill
from src.models.dining_table import DiningTable
from src.models.restaurant import Restaurant
from src.models.review import Review, ReviewDish


async def a_bill(db, v, no=1, **extra) -> Bill:
    fields = {"table_id": v.t1.id, "status": "open", "source": "live", **extra}
    bill = Bill(restaurant_id=v.r.id, bill_no=no, **fields)
    db.add(bill)
    await db.flush()
    return bill


async def add_review(db, bill, stars, at, dishes=(), comment=None) -> None:
    review = Review(
        restaurant_id=bill.restaurant_id,
        bill_id=bill.id,
        stars=stars,
        comment=comment,
        created_at=at,
    )
    db.add(review)
    await db.flush()
    db.add_all(
        [
            ReviewDish(review_id=review.id, menu_item_id=item.id, name=name, liked=liked)
            for item, name, liked in dishes
        ]
    )
    await db.flush()


async def fetch(client, db, v, role="owner"):
    await as_member(client, db, v.r.id, role)
    return await client.get(f"/api/restaurants/{v.r.slug}/reviews")


async def test_empty(client, db_session, venue):  # noqa: F811
    resp = await fetch(client, db_session, venue)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "timezone": "Asia/Karachi",
        "summary": {"count": 0, "average": None},
        "disliked": [],
        "reviews": [],
    }


async def test_summary_covers_exactly_30_days_and_the_list_does_not(client, db_session, venue):  # noqa: F811
    now = await db_session.scalar(select(func.now()))
    bill = await a_bill(db_session, venue)
    for stars, age in [
        (5, timedelta()),
        (4, timedelta(days=1)),
        (4, timedelta(days=2)),
        (4, timedelta(days=30)),
        (1, timedelta(days=30, seconds=1)),
    ]:
        bad = [(venue.naan, "Naan", False)] if stars == 1 else []
        await add_review(db_session, bill, stars, now - age, bad)
    body = (await fetch(client, db_session, venue)).json()
    assert body["summary"] == {"count": 4, "average": "4.3"}  # 4.25, rounded half up
    assert body["disliked"] == []  # the only thumbs down is too old
    assert [r["stars"] for r in body["reviews"]] == [5, 4, 4, 4, 1]


async def test_disliked_dishes_rank_by_thumbs_down(client, db_session, venue):  # noqa: F811
    now = await db_session.scalar(select(func.now()))
    bill = await a_bill(db_session, venue)
    items = {n: _item(venue.r.id, n, "100.00", 5) for n in "ABCDEFG"}
    db_session.add_all(list(items.values()))
    await db_session.flush()
    # A: 2 down, 1 up. B: 2 down. C-F: 1 down each. G: only liked.
    votes = [("A", False), ("A", False), ("A", True), ("B", False), ("B", False), ("G", True)]
    votes += [(n, False) for n in "FEDC"]
    for i, (name, liked) in enumerate(votes):
        saved = "B old" if i == 3 else name  # B was renamed between its two votes
        await add_review(db_session, bill, 3, now, [(items[name], saved, liked)])
    got = (await fetch(client, db_session, venue)).json()["disliked"]
    assert [(d["name"], d["down"], d["up"]) for d in got] == [
        ("B old", 2, 0),
        ("A", 2, 1),
        ("C", 1, 0),
        ("D", 1, 0),
        ("E", 1, 0),
    ]


async def test_the_latest_50_with_table_and_pickup_labels(client, db_session, venue):  # noqa: F811
    now = await db_session.scalar(select(func.now()))
    venue.r.pickup_prefix = "Q"
    table = await a_bill(db_session, venue)
    counter = await a_bill(db_session, venue, 2, table_id=None, pickup_no=7, pickup_day=now.date())
    for i in range(50):
        await add_review(db_session, table, 3, now - timedelta(minutes=i + 1))
    dishes = [(venue.naan, "Naan", True), (venue.karahi, "Chicken Karahi", False)]
    await add_review(db_session, counter, 2, now, dishes, "Cold")
    reviews = (await fetch(client, db_session, venue)).json()["reviews"]
    assert len(reviews) == 50
    first = reviews[0]
    # The exact fields: nothing that identifies the guest beyond table and time.
    assert set(first) == {"stars", "comment", "created_at", "table_label", "dishes"}
    assert (first["stars"], first["comment"], first["table_label"]) == (2, "Cold", "Q-007")
    assert datetime.fromisoformat(first["created_at"]) == now
    assert first["dishes"] == [
        {"name": "Chicken Karahi", "liked": False},
        {"name": "Naan", "liked": True},
    ]
    assert (reviews[1]["table_label"], reviews[1]["dishes"]) == ("T1", [])


async def test_only_this_venues_owner(client, db_session, venue):  # noqa: F811
    now = await db_session.scalar(select(func.now()))
    other = Restaurant(name="Other", slug=f"other-{venue.r.slug}", currency="PKR")
    db_session.add(other)
    await db_session.flush()
    table = DiningTable(restaurant_id=other.id, label="T9", qr_token=f"qr-{other.id}")
    db_session.add(table)
    await db_session.flush()
    theirs = Bill(
        restaurant_id=other.id, table_id=table.id, bill_no=1, status="open", source="live"
    )
    db_session.add(theirs)
    await db_session.flush()
    await add_review(db_session, theirs, 1, now, [(venue.naan, "Naan", False)], "Not yours")

    assert (await fetch(client, db_session, venue, "staff")).status_code == 403
    mine = (await fetch(client, db_session, venue)).json()
    assert (mine["summary"]["count"], mine["disliked"], mine["reviews"]) == (0, [], [])
    assert (await client.get(f"/api/restaurants/{other.slug}/reviews")).status_code == 404
