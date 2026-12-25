"""Today's sales, for owners only."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.access import RestaurantAccess, owner_access
from src.database import get_db
from src.schemas.today import TodayResponse
from src.services.today import today_sales

router = APIRouter(prefix="/api/restaurants/{slug}", tags=["owner"])


@router.get(
    "/today",
    response_model=TodayResponse,
    responses={
        401: {"description": "Unauthenticated"},
        403: {"description": "Unauthorized (Owner only)"},
        404: {"description": "Restaurant not found"},
    },
)
async def get_today(
    access: RestaurantAccess = Depends(owner_access), db: AsyncSession = Depends(get_db)
) -> TodayResponse:
    """What has been paid today, bill by bill, against a usual day of the same weekday."""
    return await today_sales(db, access.restaurant, datetime.now(UTC))
