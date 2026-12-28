"""Restaurants the signed-in user belongs to."""

from typing import Literal

from pydantic import BaseModel


class MyRestaurant(BaseModel):
    slug: str
    name: str
    city: str | None
    currency: str
    # What the guest menu is offered in, the venue's default language first.
    languages: list[str]
    role: Literal["owner", "staff"]


class MyRestaurantsResponse(BaseModel):
    restaurants: list[MyRestaurant]
