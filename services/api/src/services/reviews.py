"""Guest reviews: who may send one, and saving it. Counting is SQL; nothing goes to a model."""

import uuid
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from fastapi import HTTPException, status
from sqlalchemy import Row, exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.bill import Bill
from src.models.dining_table import DiningTable
from src.models.order import Order, OrderItem
from src.models.restaurant import Restaurant
from src.models.review import Review, ReviewDish
from src.models.session import GuestSession
from src.schemas.reviews import (
    DislikedDish,
    GuestReview,
    OwnerReview,
    OwnerReviewsResponse,
    ReviewDishOption,
    ReviewedDish,
    ReviewRequest,
    ReviewSummary,
)
from src.services.counter import pickup_label

NOT_YET = "This order can't be reviewed yet"
ALREADY_SENT = "You have already sent a review"


async def _dishes(db: AsyncSession, session_id: uuid.UUID, bill_id: uuid.UUID) -> list[Row]:
    """The dishes this phone ordered on the bill, once each, in the order first ordered."""
    rows = await db.execute(
        select(OrderItem.menu_item_id, OrderItem.item_name, OrderItem.kitchen_name)
        .join(Order, Order.id == OrderItem.order_id)
        .where(
            Order.bill_id == bill_id,
            Order.guest_session_id == session_id,
            Order.status != "cancelled",
            OrderItem.is_pay_forward.is_(False),
        )
        .order_by(Order.placed_at, Order.id, OrderItem.id)
    )
    first: dict[uuid.UUID, Row] = {}
    for row in rows:
        first.setdefault(row.menu_item_id, row)
    return list(first.values())


async def guest_review(
    db: AsyncSession,
    session: GuestSession,
    bill: Bill,
    order_status: str | None,
    google_url: str | None,
) -> GuestReview | None:
    """What the order page shows: None until the bill is paid (and a counter order collected)."""
    if bill.status != "settled":
        return None
    sent = await db.scalar(
        select(exists().where(Review.bill_id == bill.id, Review.guest_session_id == session.id))
    )
    if not sent and bill.pickup_no is not None and order_status != "collected":
        return None  # counter guests pay before they eat
    dishes = await _dishes(db, session.id, bill.id)
    if not sent and not dishes:
        return None
    return GuestReview(
        sent=sent,
        dishes=[ReviewDishOption(menu_item_id=d.menu_item_id, name=d.item_name) for d in dishes],
        google_url=google_url,
    )


async def save_review(
    db: AsyncSession, session: GuestSession, bill: Bill, payload: ReviewRequest
) -> None:
    """Add the review. The caller has checked guest_review and commits."""
    dishes = await _dishes(db, session.id, bill.id)
    names = {d.menu_item_id: d.kitchen_name or d.item_name for d in dishes}
    if any(d.menu_item_id not in names for d in payload.dishes):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Not a dish you ordered"
        )
    review = Review(
        restaurant_id=bill.restaurant_id,
        bill_id=bill.id,
        guest_session_id=session.id,
        stars=payload.stars,
        comment=payload.comment,
    )
    try:
        async with db.begin_nested():
            db.add(review)
            await db.flush()
    except IntegrityError as e:  # a second tap won the race on uq_review_bill_session
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=ALREADY_SENT) from e
    db.add_all(
        [
            ReviewDish(
                review_id=review.id,
                menu_item_id=d.menu_item_id,
                name=names[d.menu_item_id],
                liked=d.liked,
            )
            for d in payload.dishes
        ]
    )


WINDOW = timedelta(days=30)
LATEST = 50
TOP_DISLIKED = 5


async def owner_reviews(db: AsyncSession, restaurant: Restaurant) -> OwnerReviewsResponse:
    recent = (Review.restaurant_id == restaurant.id, Review.created_at >= func.now() - WINDOW)
    count, average = (
        await db.execute(select(func.count(), func.avg(Review.stars)).where(*recent))
    ).one()

    down = func.count().filter(ReviewDish.liked.is_(False))
    up = func.count().filter(ReviewDish.liked.is_(True))
    name = func.max(ReviewDish.name)  # shortcut: a renamed dish shows one of its names
    disliked = await db.execute(
        select(name.label("name"), down.label("down"), up.label("up"))
        .select_from(ReviewDish)
        .join(Review, Review.id == ReviewDish.review_id)
        .where(*recent)
        .group_by(ReviewDish.menu_item_id)
        .having(down > 0)
        .order_by(down.desc(), up, name)
        .limit(TOP_DISLIKED)
    )

    latest = (
        await db.execute(
            select(Review, DiningTable.label, Bill.pickup_no)
            .join(Bill, Bill.id == Review.bill_id)
            .outerjoin(DiningTable, DiningTable.id == Bill.table_id)
            .where(Review.restaurant_id == restaurant.id)
            .order_by(Review.created_at.desc(), Review.id)
            .limit(LATEST)
        )
    ).all()
    dishes: dict[uuid.UUID, list[ReviewedDish]] = {}
    for d in await db.scalars(
        select(ReviewDish)
        .where(ReviewDish.review_id.in_([review.id for review, _, _ in latest]))
        .order_by(ReviewDish.name)
    ):
        dishes.setdefault(d.review_id, []).append(ReviewedDish(name=d.name, liked=d.liked))

    return OwnerReviewsResponse(
        timezone=restaurant.timezone,
        summary=ReviewSummary(
            count=count,
            average=None if average is None else average.quantize(Decimal("0.1"), ROUND_HALF_UP),
        ),
        disliked=[DislikedDish(name=d.name, down=d.down, up=d.up) for d in disliked],
        reviews=[
            OwnerReview(
                stars=review.stars,
                comment=review.comment,
                created_at=review.created_at,
                table_label=(
                    pickup_label(restaurant.pickup_prefix, pickup_no) if pickup_no else label
                ),
                dishes=dishes.get(review.id, []),
            )
            for review, label, pickup_no in latest
        ],
    )
