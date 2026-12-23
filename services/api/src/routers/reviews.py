"""Guest reviews, for owners only."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.access import RestaurantAccess, owner_access
from src.database import get_db
from src.schemas.reviews import OwnerReviewsResponse
from src.services.reviews import owner_reviews

router = APIRouter(prefix="/api/restaurants/{slug}", tags=["owner"])


@router.get(
    "/reviews",
    response_model=OwnerReviewsResponse,
    responses={
        401: {"description": "Unauthenticated"},
        403: {"description": "Unauthorized (Owner only)"},
        404: {"description": "Restaurant not found"},
    },
)
async def get_reviews(
    access: RestaurantAccess = Depends(owner_access), db: AsyncSession = Depends(get_db)
) -> OwnerReviewsResponse:
    """The last 30 days in numbers, the dishes guests didn't like, and the latest 50 reviews."""
    return await owner_reviews(db, access.restaurant)
