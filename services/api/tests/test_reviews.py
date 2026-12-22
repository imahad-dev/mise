"""Guest reviews: one per phone per settled bill, private to the owner (reviews spec)."""

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from tests.test_bills import venue  # noqa: F401  (reuses the venue fixture)

from src.models.bill import Bill
from src.models.review import Review, ReviewDish


async def a_bill(db, v) -> Bill:
    bill = Bill(restaurant_id=v.r.id, table_id=v.t1.id, bill_no=1, status="open", source="live")
    db.add(bill)
    await db.flush()
    return bill


@pytest.mark.parametrize(
    ("bad", "constraint"),
    [
        ({"stars": 0}, "chk_review_stars"),
        ({"stars": 6}, "chk_review_stars"),
        ({"stars": 3, "comment": "x" * 501}, "chk_review_comment"),
    ],
)
async def test_the_database_refuses_a_bad_review(db_session, venue, bad, constraint):  # noqa: F811
    bill = await a_bill(db_session, venue)
    db_session.add(Review(restaurant_id=venue.r.id, bill_id=bill.id, **bad))
    with pytest.raises(IntegrityError, match=constraint):
        await db_session.flush()


async def test_one_review_per_phone_per_bill_and_it_goes_with_the_bill(db_session, venue):  # noqa: F811
    bill = await a_bill(db_session, venue)
    fields = {
        "restaurant_id": venue.r.id,
        "bill_id": bill.id,
        "guest_session_id": venue.session_t1.id,
        "stars": 4,
    }
    first = Review(**fields)
    db_session.add(first)
    await db_session.flush()
    db_session.add(
        ReviewDish(review_id=first.id, menu_item_id=venue.naan.id, name="Naan", liked=True)
    )
    await db_session.flush()
    with pytest.raises(IntegrityError):
        async with db_session.begin_nested():
            db_session.add(Review(**fields))
            await db_session.flush()
    review_id = first.id
    await db_session.execute(delete(Bill).where(Bill.id == bill.id))
    left = select(func.count()).select_from(ReviewDish).where(ReviewDish.review_id == review_id)
    assert await db_session.scalar(left) == 0
