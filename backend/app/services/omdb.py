import os
from datetime import datetime, timedelta, timezone

import requests

from ..database import mongo


OMDB_URL = "https://www.omdbapi.com/"


class OMDbError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.message = message
        self.status = status


def _get(key):
    return os.getenv("OMDB_API_KEY", "")


def search_movies(title, year=None, media_type=None, page=1):
    if not title or len(title.strip()) < 2:
        raise OMDbError("Enter at least two characters", 400)
    if not _get("OMDB_API_KEY"):
        raise OMDbError("OMDb API key is not configured", 503)
    params = {"apikey": _get("OMDB_API_KEY"), "s": title.strip(), "page": max(1, min(page, 100))}
    if year:
        params["y"] = year
    if media_type in ("movie", "series", "episode"):
        params["type"] = media_type
    try:
        response = requests.get(OMDB_URL, params=params, timeout=8)
        response.raise_for_status()
        data = response.json()
    except requests.Timeout:
        raise OMDbError("OMDb timed out", 504)
    except requests.RequestException:
        raise OMDbError("Unable to reach OMDb", 502)
    if data.get("Response") != "True":
        message = data.get("Error", "No results found")
        if "invalid api key" in message.lower():
            raise OMDbError("The OMDb API key is invalid", 502)
        if "limit" in message.lower() or "rate" in message.lower():
            raise OMDbError("The OMDb request limit was reached", 429)
        return {"Search": [], "totalResults": "0"}
    return {
        "Search": data.get("Search", []),
        "totalResults": data.get("totalResults", "0"),
    }


def get_movie(imdb_id):
    if not imdb_id or not imdb_id.startswith("tt"):
        raise OMDbError("Invalid IMDb ID", 400)
    cache = mongo.collection("movie_cache").find_one({
        "imdb_id": imdb_id,
        "expires_at": {"$gt": datetime.now(timezone.utc)},
    })
    if cache:
        return cache["data"]
    if not _get("OMDB_API_KEY"):
        raise OMDbError("OMDb API key is not configured", 503)
    try:
        response = requests.get(
            OMDB_URL,
            params={"apikey": _get("OMDB_API_KEY"), "i": imdb_id, "plot": "full"},
            timeout=8,
        )
        response.raise_for_status()
        data = response.json()
    except requests.Timeout:
        raise OMDbError("OMDb timed out", 504)
    except requests.RequestException:
        raise OMDbError("Unable to reach OMDb", 502)
    if data.get("Response") != "True":
        message = data.get("Error", "Movie not found")
        if "invalid api key" in message.lower():
            raise OMDbError("The OMDb API key is invalid", 502)
        raise OMDbError(message, 404)
    mongo.collection("movie_cache").update_one(
        {"imdb_id": imdb_id},
        {"$set": {
            "imdb_id": imdb_id,
            "data": data,
            "expires_at": datetime.now(timezone.utc) + timedelta(hours=12),
        }},
        upsert=True,
    )
    return data
