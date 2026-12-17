import hashlib
import json
import logging
import re
import time
from concurrent.futures import Future, ThreadPoolExecutor
from contextvars import copy_context
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from threading import BoundedSemaphore, Lock

import requests
from flask import current_app
from pymongo.errors import PyMongoError

from ..database import mongo


OMDB_URL = "https://www.omdbapi.com/"
MOVIE_CACHE_TTL = timedelta(hours=6)
CURATED_CACHE_TTL = timedelta(hours=1)
CURATED_ID_CACHE_TTL = timedelta(hours=1)
SEARCH_CACHE_TTL = timedelta(minutes=15)
OMDB_RATE_LIMIT_COOLDOWN = timedelta(minutes=1)
CURATED_WORKERS = 4
OMDB_MAX_CONCURRENT_REQUESTS = 4
logger = logging.getLogger(__name__)
_curated_executor = ThreadPoolExecutor(max_workers=CURATED_WORKERS, thread_name_prefix="curated")
_omdb_slots = BoundedSemaphore(OMDB_MAX_CONCURRENT_REQUESTS)
_movie_futures_lock = Lock()
_movie_futures: dict[str, Future] = {}


class OMDbError(Exception):
    def __init__(self, message, status=502, retry_after=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.retry_after = retry_after


def _retry_after_seconds(response):
    retry_after = response.headers.get("Retry-After") if response is not None else None
    if retry_after:
        try:
            return max(1, min(int(retry_after), 3600))
        except ValueError:
            try:
                retry_at = parsedate_to_datetime(retry_after)
                if retry_at.tzinfo is None:
                    retry_at = retry_at.replace(tzinfo=timezone.utc)
                seconds = (retry_at - datetime.now(timezone.utc)).total_seconds()
                return max(1, min(int(seconds), 3600))
            except (TypeError, ValueError, OverflowError):
                pass
    return int(OMDB_RATE_LIMIT_COOLDOWN.total_seconds())


def _api_key():
    return current_app.config.get("OMDB_API_KEY", "")


def _read_cache(collection_name, query, cache_name):
    try:
        return mongo.collection(collection_name).find_one(query)
    except PyMongoError as error:
        logger.warning("%s cache read failed (%s)", cache_name, type(error).__name__)
        return None


def _write_cache(collection_name, query, document, cache_name):
    try:
        mongo.collection(collection_name).update_one(
            query,
            {"$set": document},
            upsert=True,
        )
    except PyMongoError as error:
        logger.warning("%s cache write failed (%s)", cache_name, type(error).__name__)


def _request_omdb(params, operation):
    if not _omdb_slots.acquire(timeout=10):
        logger.warning("OMDb request rejected because all request slots are busy")
        raise OMDbError("OMDb is busy; try again shortly", 503)
    started = time.perf_counter()
    try:
        try:
            response = requests.get(OMDB_URL, params=params, timeout=(3.05, 8))
            response.raise_for_status()
            data = response.json()
        except requests.Timeout as error:
            logger.warning("OMDb %s request timed out", operation)
            raise OMDbError("OMDb timed out", 504) from error
        except requests.HTTPError as error:
            status = error.response.status_code if error.response is not None else None
            logger.warning("OMDb %s request returned HTTP status %s", operation, status or "unknown")
            if status == 429:
                retry_after = _retry_after_seconds(error.response)
                logger.warning("OMDb %s rate-limited; retry-after=%s seconds", operation, retry_after)
                raise OMDbError(
                    "The OMDb request limit was reached",
                    429,
                    retry_after=retry_after,
                ) from error
            raise OMDbError("Unable to reach OMDb", 502) from error
        except ValueError as error:
            logger.warning("OMDb %s request returned invalid JSON", operation)
            raise OMDbError("OMDb returned an invalid response", 502) from error
        except requests.RequestException as error:
            logger.warning("OMDb %s request failed (%s)", operation, type(error).__name__)
            raise OMDbError("Unable to reach OMDb", 502) from error
    finally:
        _omdb_slots.release()
    if not isinstance(data, dict) or data.get("Response") not in ("True", "False"):
        logger.warning("OMDb %s response had an unexpected shape", operation)
        raise OMDbError("OMDb returned an invalid response", 502)
    logger.info(
        "OMDb %s request completed in %d ms",
        operation,
        round((time.perf_counter() - started) * 1000),
    )
    return data


def _omdb_error(data, not_found=False):
    message = str(data.get("Error", "Movie not found" if not_found else "No results found"))
    lowered = message.lower()
    if "invalid api key" in lowered:
        return OMDbError("The OMDb API key is invalid", 502)
    if "limit" in lowered or "rate" in lowered:
        return OMDbError(
            "The OMDb request limit was reached",
            429,
            retry_after=int(OMDB_RATE_LIMIT_COOLDOWN.total_seconds()),
        )
    if not_found:
        return OMDbError("Movie not found", 404)
    return None


def search_movies(title, year=None, media_type=None, page=1):
    if not title or len(title.strip()) < 2:
        raise OMDbError("Enter at least two characters", 400)
    api_key = _api_key()
    if not api_key:
        raise OMDbError("OMDb API key is not configured", 503)
    params = {"s": title.strip().casefold(), "page": max(1, min(page, 100))}
    if year:
        params["y"] = year
    if media_type in ("movie", "series", "episode"):
        params["type"] = media_type
    cache_key = hashlib.sha256(
        json.dumps(params, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    now = datetime.now(timezone.utc)
    cached = _read_cache(
        "search_cache",
        {"cache_key": cache_key, "expires_at": {"$gt": now}},
        "Search",
    )
    if cached:
        logger.info("OMDb search cache hit")
        return cached["data"]
    request_params = {**params, "apikey": api_key}
    data = _request_omdb(request_params, "search")
    if data.get("Response") != "True":
        error = _omdb_error(data)
        if error:
            raise error
        return {"Search": [], "totalResults": "0"}
    if not isinstance(data.get("Search"), list):
        logger.warning("OMDb search response did not contain a result list")
        raise OMDbError("OMDb returned an invalid search response", 502)
    if any(
        not isinstance(item, dict)
        or not all(isinstance(item.get(field), str) and item[field] for field in ("Title", "Year", "imdbID", "Type"))
        for item in data["Search"]
    ):
        logger.warning("OMDb search response contained an invalid movie entry")
        raise OMDbError("OMDb returned an invalid search response", 502)
    result = {
        "Search": data.get("Search", []),
        "totalResults": data.get("totalResults", "0"),
    }
    _write_cache(
        "search_cache",
        {"cache_key": cache_key},
        {
            "cache_key": cache_key,
            "data": result,
            "expires_at": now + SEARCH_CACHE_TTL,
        },
        "Search",
    )
    return result


def _load_movie(imdb_id, api_key):
    if not api_key:
        raise OMDbError("OMDb API key is not configured", 503)
    try:
        data = _request_omdb(
            {"apikey": api_key, "i": imdb_id, "plot": "full"},
            "detail",
        )
        if data.get("Response") != "True":
            raise _omdb_error(data, not_found=True)
    except OMDbError as error:
        if error.status == 429:
            retry_after = error.retry_after or int(OMDB_RATE_LIMIT_COOLDOWN.total_seconds())
            _write_cache(
                "movie_cache",
                {"imdb_id": imdb_id},
                {
                    "imdb_id": imdb_id,
                    "data": None,
                    "error": error.message,
                    "status": error.status,
                    "expires_at": datetime.now(timezone.utc) + timedelta(seconds=retry_after),
                },
                "Movie",
            )
        raise
    if not isinstance(data.get("Title"), str) or data.get("imdbID") != imdb_id:
        logger.warning("OMDb detail response did not match the requested IMDb ID")
        raise OMDbError("OMDb returned an invalid movie response", 502)
    now = datetime.now(timezone.utc)
    _write_cache(
        "movie_cache",
        {"imdb_id": imdb_id},
        {
            "imdb_id": imdb_id,
            "data": data,
            "expires_at": now + MOVIE_CACHE_TTL,
        },
        "Movie",
    )
    return data


def _get_movie(imdb_id, api_key):
    if not imdb_id or not re.fullmatch(r"tt\d{7,10}", imdb_id):
        raise OMDbError("Invalid IMDb ID", 400)
    now = datetime.now(timezone.utc)
    cached = _read_cache(
        "movie_cache",
        {
            "imdb_id": imdb_id,
            "expires_at": {"$gt": now},
        },
        "Movie",
    )
    if cached:
        if cached.get("error"):
            logger.info("Movie detail rate-limit cooldown cache hit")
            raise OMDbError(
                cached["error"],
                cached.get("status", 429),
                retry_after=max(1, int((cached["expires_at"] - now).total_seconds())),
            )
        logger.info("Movie detail cache hit")
        return cached["data"]

    with _movie_futures_lock:
        future = _movie_futures.get(imdb_id)
        is_owner = future is None
        if is_owner:
            future = Future()
            _movie_futures[imdb_id] = future

    if not is_owner:
        return future.result()

    try:
        movie = _load_movie(imdb_id, api_key)
        future.set_result(movie)
        return movie
    except Exception as error:
        future.set_exception(error)
        raise
    finally:
        with _movie_futures_lock:
            if _movie_futures.get(imdb_id) is future:
                del _movie_futures[imdb_id]


def get_movie(imdb_id):
    return _get_movie(imdb_id, _api_key())


def get_curated_movies(section, imdb_ids):
    ids = get_curated_ids(section, imdb_ids)
    now = datetime.now(timezone.utc)
    cached = _read_cache(
        "curated_cache",
        {
            "section": section,
            "imdb_ids": ids,
            "expires_at": {"$gt": now},
        },
        "Curated",
    )
    if cached:
        logger.info("Curated section cache hit section=%s", section)
        return {"movies": cached["movies"], "warning": None}

    futures = [
        _curated_executor.submit(copy_context().run, get_movie, imdb_id)
        for imdb_id in ids
    ]
    movies = []
    failures = []
    for imdb_id, future in zip(ids, futures):
        try:
            movies.append(future.result())
        except OMDbError as error:
            failures.append(error)
            logger.warning(
                "Curated title request failed section=%s (%s)",
                section,
                type(error).__name__,
            )

    if not movies and failures:
        raise failures[0]
    if not failures:
        _write_cache(
            "curated_cache",
            {"section": section},
            {
                "section": section,
                "imdb_ids": ids,
                "movies": movies,
                "expires_at": now + CURATED_CACHE_TTL,
            },
            "Curated",
        )
    return {
        "movies": movies,
        "warning": f"{len(failures)} curated title(s) could not be loaded." if failures else None,
    }


def get_curated_ids(section, imdb_ids):
    now = datetime.now(timezone.utc)
    cached = _read_cache(
        "curated_id_cache",
        {"section": section, "expires_at": {"$gt": now}},
        "Curated ID",
    )
    if cached and isinstance(cached.get("ids"), list):
        logger.info("Curated ID cache hit section=%s", section)
        return cached["ids"]

    ids = list(dict.fromkeys(imdb_ids))
    _write_cache(
        "curated_id_cache",
        {"section": section},
        {
            "section": section,
            "ids": ids,
            "expires_at": now + CURATED_ID_CACHE_TTL,
        },
        "Curated ID",
    )
    return ids
