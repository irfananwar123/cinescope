from datetime import datetime, timedelta, timezone
import logging
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app import create_app


@pytest.fixture
def client(monkeypatch):
    from app.database import mongo

    monkeypatch.setattr(mongo, "init_app", lambda _app: None)
    app = create_app({
        "TESTING": True,
        "MONGO_URI": "mongodb://localhost:27017",
        "MONGO_DB": "cinescope_test",
        "OMDB_API_KEY": "test-key-not-a-real-credential",
    })
    with app.test_client() as test_client:
        yield test_client


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.get_json()["status"] == "ok"


def test_security_headers(client):
    response = client.get("/api/health")
    assert response.headers["X-Content-Type-Options"] == "nosniff"


def test_mongo_index_failure_diagnostic_logging(monkeypatch, caplog):
    from pymongo.errors import OperationFailure

    from app import database

    class FakeClient:
        def __getitem__(self, _database_name):
            return object()

    manager = database.MongoManager()
    monkeypatch.setattr(database, "MongoClient", lambda *_args, **_kwargs: FakeClient())
    monkeypatch.setattr(
        manager,
        "_ensure_indexes",
        lambda: (_ for _ in ()).throw(
            OperationFailure(
                "not authorized; mongodb://user:secret@host/cinescope "
                "api_key=top-secret"
            )
        ),
    )

    with caplog.at_level(logging.WARNING):
        manager.init_app(
            SimpleNamespace(
                config={
                    "MONGO_URI": "mongodb://user:secret@host/cinescope",
                    "MONGO_DB": "cinescope",
                }
            )
        )

    log = caplog.text
    assert "stage=index_initialization" in log
    assert "exception_class=OperationFailure" in log
    assert "exception_message=not authorized" in log
    assert "REDACTED_MONGO_URI" in log
    assert "secret" not in log
    assert "top-secret" not in log
    assert "mongodb://user" not in log


@patch("app.routes.movies.search_movies")
def test_movie_search(mock_search, client):
    mock_search.return_value = {"Search": [{"Title": "Test"}], "totalResults": "1"}
    response = client.get("/api/movies/search?title=Test")
    assert response.status_code == 200
    assert response.get_json()["totalResults"] == "1"


@patch("app.routes.movies.get_movie")
def test_movie_details(mock_details, client):
    mock_details.return_value = {"Title": "Test", "imdbID": "tt0000001"}
    response = client.get("/api/movies/tt0000001")
    assert response.status_code == 200
    assert response.get_json()["Title"] == "Test"


def test_curated_catalog_ids_are_valid():
    import re

    from app.routes.movies import CURATED

    for section, imdb_ids in CURATED.items():
        assert imdb_ids, f"{section} has no IMDb IDs"
        assert len(imdb_ids) == len(set(imdb_ids)), f"{section} has duplicate IMDb IDs"
        assert all(re.fullmatch(r"tt\d{7,10}", imdb_id) for imdb_id in imdb_ids), section


@pytest.mark.parametrize("section", ["picks", "featured", "topRated", "animation", "documentary", "bollywood"])
@patch("app.routes.movies.get_curated_movies")
def test_curated_sections(mock_curated, section, client):
    mock_curated.return_value = {
        "movies": [{"Title": "The Dark Knight", "imdbID": "tt0468569"}],
        "warning": None,
    }
    response = client.get(f"/api/movies/curated?section={section}")
    assert response.status_code == 200
    assert response.get_json()["movies"][0]["imdbID"] == "tt0468569"
    mock_curated.assert_called_once()


def test_curated_section_cache_is_reused(monkeypatch):
    from app.services import omdb

    cache = {"curated_cache": {}, "curated_id_cache": {}}
    fetches = []

    def read_cache(collection, query, _name):
        stored = cache[collection].get(query.get("section"))
        if stored and stored["expires_at"] > query["expires_at"]["$gt"]:
            return stored
        return None

    def write_cache(collection, _query, document, _name):
        cache[collection][document["section"]] = document

    def fetch_movie(imdb_id):
        fetches.append(imdb_id)
        return {"Title": "The Dark Knight", "imdbID": imdb_id}

    monkeypatch.setattr(omdb, "_read_cache", read_cache)
    monkeypatch.setattr(omdb, "_write_cache", write_cache)
    monkeypatch.setattr(omdb, "get_movie", fetch_movie)

    first = omdb.get_curated_movies("featured", ["tt0468569"])
    second = omdb.get_curated_movies("featured", ["tt0468569"])

    assert first["movies"] == second["movies"]
    assert len(fetches) == 1
    remaining = cache["curated_cache"]["featured"]["expires_at"] - datetime.now(timezone.utc)
    assert timedelta(minutes=59) < remaining <= timedelta(hours=1)
    assert cache["curated_id_cache"]["featured"]["ids"] == ["tt0468569"]


def test_curated_fetch_concurrency_is_bounded(monkeypatch):
    from threading import Lock
    from time import sleep

    from app.services import omdb

    current = 0
    maximum = 0
    guard = Lock()

    def read_cache(*_args):
        return None

    def write_cache(*_args):
        return None

    def fetch_movie(imdb_id):
        nonlocal current, maximum
        with guard:
            current += 1
            maximum = max(maximum, current)
        sleep(0.02)
        with guard:
            current -= 1
        return {"Title": imdb_id, "imdbID": imdb_id}

    monkeypatch.setattr(omdb, "_read_cache", read_cache)
    monkeypatch.setattr(omdb, "_write_cache", write_cache)
    monkeypatch.setattr(omdb, "get_movie", fetch_movie)

    result = omdb.get_curated_movies("test", [f"tt{index:07}" for index in range(10)])

    assert len(result["movies"]) == 10
    assert maximum <= omdb.CURATED_WORKERS


def test_omdb_request_concurrency_is_bounded(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Lock
    from time import sleep

    from app.services import omdb

    current = 0
    maximum = 0
    guard = Lock()

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"Response": "False", "Error": "Movie not found"}

    def fake_get(*_args, **_kwargs):
        nonlocal current, maximum
        with guard:
            current += 1
            maximum = max(maximum, current)
        sleep(0.02)
        with guard:
            current -= 1
        return FakeResponse()

    monkeypatch.setattr(omdb.requests, "get", fake_get)

    with ThreadPoolExecutor(max_workers=8) as executor:
        responses = list(executor.map(lambda _: omdb._request_omdb({}, "test"), range(8)))

    assert len(responses) == 8
    assert 1 < maximum <= omdb.OMDB_MAX_CONCURRENT_REQUESTS


def test_auth_me_unauthenticated(client):
    response = client.get("/api/auth/me")
    assert response.status_code == 200
    assert response.get_json()["user"] is None
    assert response.get_json()["csrfToken"]


def test_login_with_valid_credentials(client, monkeypatch):
    from app.database import mongo
    from app.security import hash_password

    csrf = client.get("/api/auth/me").get_json()["csrfToken"]
    user = {
        "_id": "507f1f77bcf86cd799439011",
        "name": "Test User",
        "email": "test@example.com",
        "password_hash": hash_password("StrongPassword1"),
    }

    class FakeCollection:
        def find_one(self, query):
            if query.get("email") == user["email"]:
                return user
            return None

        def insert_one(self, _document):
            return SimpleNamespace(inserted_id="session-id")

    monkeypatch.setattr(mongo, "collection", lambda _name: FakeCollection())

    response = client.post(
        "/api/auth/login",
        json={"email": user["email"], "password": "StrongPassword1"},
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 200
    assert response.get_json()["user"]["email"] == user["email"]
    assert response.get_json()["csrfToken"]


def test_login_route_rate_limit(client, monkeypatch):
    from app.database import mongo

    remote = "192.0.2.44"
    csrf = client.get(
        "/api/auth/me",
        environ_base={"REMOTE_ADDR": remote},
    ).get_json()["csrfToken"]

    class FakeUsers:
        def find_one(self, _query):
            return None

    monkeypatch.setattr(mongo, "collection", lambda _name: FakeUsers())

    responses = [
        client.post(
            "/api/auth/login",
            json={"email": "missing@example.com", "password": "WrongPassword1"},
            headers={"X-CSRF-Token": csrf},
            environ_base={"REMOTE_ADDR": remote},
        )
        for _ in range(11)
    ]

    assert all(response.status_code == 401 for response in responses[:10])
    assert responses[10].status_code == 429


def test_password_strength_rejects_long_bcrypt_input():
    from app.security import password_is_strong

    assert password_is_strong("A1" + "a" * 70)
    assert not password_is_strong("A1" + "a" * 71)


def test_movie_details_uses_backend_configured_omdb_key(client, monkeypatch):
    from app.services import omdb

    class FakeCollection:
        def find_one(self, _query):
            return None

        def update_one(self, *_args, **_kwargs):
            return None

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "Response": "True",
                "Title": "The Dark Knight",
                "Year": "2008",
                "Poster": "https://example.test/poster.jpg",
                "imdbID": "tt0468569",
                "imdbRating": "9.0",
            }

    requested = {}

    def fake_get(_url, params, timeout):
        requested.update(params)
        assert timeout == (3.05, 8)
        return FakeResponse()

    monkeypatch.setattr(omdb.mongo, "collection", lambda _name: FakeCollection())
    monkeypatch.setattr(omdb.requests, "get", fake_get)

    response = client.get("/api/movies/tt0468569")
    assert response.status_code == 200
    assert response.get_json()["Title"] == "The Dark Knight"
    assert requested["apikey"] == "test-key-not-a-real-credential"
    assert "apikey" not in response.get_data(as_text=True)


def test_movie_details_cache_prevents_repeated_omdb_requests(client, monkeypatch):
    from app.services import omdb

    class MovieCache:
        rows = {}

        def find_one(self, query):
            movie = self.rows.get(query["imdb_id"])
            if movie and movie["expires_at"] > query["expires_at"]["$gt"]:
                return movie
            return None

        def update_one(self, query, update, upsert):
            assert upsert
            self.rows[query["imdb_id"]] = update["$set"]

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "Response": "True",
                "Title": "The Dark Knight",
                "imdbID": "tt0468569",
                "Poster": "https://example.test/poster.jpg",
            }

    cache = MovieCache()
    requests = []
    monkeypatch.setattr(omdb.mongo, "collection", lambda _name: cache)
    monkeypatch.setattr(
        omdb.requests,
        "get",
        lambda *_args, **_kwargs: (requests.append("omdb") or FakeResponse()),
    )

    first = client.get("/api/movies/tt0468569")
    second = client.get("/api/movies/tt0468569")

    assert first.status_code == second.status_code == 200
    assert first.get_json()["Title"] == second.get_json()["Title"] == "The Dark Knight"
    assert len(requests) == 1
    remaining = cache.rows["tt0468569"]["expires_at"] - datetime.now(timezone.utc)
    assert timedelta(hours=5, minutes=59) < remaining <= timedelta(hours=6)


def test_simultaneous_requests_for_same_movie_share_one_omdb_call(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from time import sleep

    from app.services import omdb

    class MovieCache:
        row = None

        def find_one(self, query):
            if self.row and self.row["expires_at"] > query["expires_at"]["$gt"]:
                return self.row
            return None

        def update_one(self, _query, update, upsert):
            assert upsert
            self.row = update["$set"]

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "Response": "True",
                "Title": "The Dark Knight",
                "imdbID": "tt0468569",
            }

    cache = MovieCache()
    requests_made = []

    def fake_get(*_args, **_kwargs):
        requests_made.append("omdb")
        sleep(0.03)
        return FakeResponse()

    monkeypatch.setattr(omdb.mongo, "collection", lambda _name: cache)
    monkeypatch.setattr(omdb.requests, "get", fake_get)

    with ThreadPoolExecutor(max_workers=6) as executor:
        movies = list(executor.map(lambda _: omdb._get_movie("tt0468569", "test-key"), range(6)))

    assert all(movie["Title"] == "The Dark Knight" for movie in movies)
    assert len(requests_made) == 1


def test_movie_details_without_key_returns_configuration_error(client, monkeypatch):
    from app.services import omdb

    class FakeCollection:
        def find_one(self, _query):
            return None

    monkeypatch.setattr(omdb.mongo, "collection", lambda _name: FakeCollection())
    client.application.config["OMDB_API_KEY"] = ""

    response = client.get("/api/movies/tt0468569")
    assert response.status_code == 503
    assert response.get_json()["error"] == "OMDb API key is not configured"


def test_invalid_omdb_key_is_reported_without_echoing_key(client, monkeypatch):
    from app.services import omdb

    class FakeCollection:
        def find_one(self, _query):
            return None

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"Response": "False", "Error": "Invalid API key!"}

    monkeypatch.setattr(omdb.mongo, "collection", lambda _name: FakeCollection())
    monkeypatch.setattr(omdb.requests, "get", lambda *_args, **_kwargs: FakeResponse())

    response = client.get("/api/movies/tt0468569")
    assert response.status_code == 502
    assert response.get_json()["error"] == "The OMDb API key is invalid"
    assert "test-key-not-a-real-credential" not in response.get_data(as_text=True)


def test_omdb_timeout_returns_safe_gateway_error(client, monkeypatch):
    from app.services import omdb

    class FakeCollection:
        def find_one(self, _query):
            return None

    def timeout(*_args, **_kwargs):
        raise omdb.requests.Timeout()

    monkeypatch.setattr(omdb.mongo, "collection", lambda _name: FakeCollection())
    monkeypatch.setattr(omdb.requests, "get", timeout)

    response = client.get("/api/movies/tt0468569")

    assert response.status_code == 504
    assert response.get_json()["error"] == "OMDb timed out"


def test_movie_detail_route_limit_overrides_global_hourly_limit(client, monkeypatch):
    from app.routes import movies

    monkeypatch.setattr(
        movies,
        "get_movie",
        lambda imdb_id: {"Title": "The Dark Knight", "imdbID": imdb_id},
    )

    responses = [client.get("/api/movies/tt0468569") for _ in range(201)]

    assert all(response.status_code == 200 for response in responses)


def test_default_rate_limit_remains_enabled(client):
    responses = [client.get("/api/health") for _ in range(201)]

    assert all(response.status_code == 200 for response in responses[:200])
    assert responses[200].status_code == 429
    assert responses[200].get_json()["error"] == "Too many requests"


def test_upstream_rate_limit_is_cached_for_retry_after(client, monkeypatch):
    from app.services import omdb

    class MovieCache:
        row = None

        def find_one(self, query):
            if self.row and self.row["expires_at"] > query["expires_at"]["$gt"]:
                return self.row
            return None

        def update_one(self, _query, update, upsert):
            assert upsert
            self.row = update["$set"]

    class RateLimitedResponse:
        status_code = 429
        headers = {"Retry-After": "120"}

        def raise_for_status(self):
            error = omdb.requests.HTTPError("upstream rate limited")
            error.response = self
            raise error

    cache = MovieCache()
    requests_made = []
    monkeypatch.setattr(omdb.mongo, "collection", lambda _name: cache)
    monkeypatch.setattr(
        omdb.requests,
        "get",
        lambda *_args, **_kwargs: (requests_made.append("omdb") or RateLimitedResponse()),
    )

    first = client.get("/api/movies/tt0468569")
    second = client.get("/api/movies/tt0468569")

    assert first.status_code == second.status_code == 429
    assert first.get_json()["error"] == "The OMDb request limit was reached"
    assert len(requests_made) == 1
    remaining = cache.row["expires_at"] - datetime.now(timezone.utc)
    assert timedelta(seconds=119) < remaining <= timedelta(seconds=120)


def _cors_app(monkeypatch, **environment):
    from app import create_app
    from app.database import mongo

    monkeypatch.setattr(mongo, "init_app", lambda _app: None)
    for key in ("FRONTEND_ORIGIN", "COOKIE_SECURE"):
        monkeypatch.delenv(key, raising=False)
    for key, value in environment.items():
        monkeypatch.setenv(key, value)
    return create_app({"TESTING": True})


def test_cors_always_allows_production_and_development_origins(monkeypatch):
    app = _cors_app(monkeypatch)
    origins = app.config["FRONTEND_ORIGIN"]
    assert "https://moviees.free.je" in origins
    assert "http://localhost:5173" in origins
    assert "*" not in origins

    client = app.test_client()
    for origin in origins:
        response = client.get("/api/health", headers={"Origin": origin})
        assert response.headers.get("Access-Control-Allow-Origin") == origin
        assert response.headers.get("Access-Control-Allow-Credentials") == "true"
    rejected = client.get("/api/health", headers={"Origin": "https://untrusted.example"})
    assert "Access-Control-Allow-Origin" not in rejected.headers


def test_cors_adds_configured_origins_without_removing_defaults(monkeypatch):
    app = _cors_app(monkeypatch, FRONTEND_ORIGIN="https://old-pages.example.pages.dev")
    origins = app.config["FRONTEND_ORIGIN"]
    assert "https://moviees.free.je" in origins
    assert "http://localhost:5173" in origins
    assert "https://old-pages.example.pages.dev" in origins
    assert "*" not in origins


def test_options_preflight_succeeds_for_every_api_endpoint(monkeypatch):
    app = _cors_app(monkeypatch)
    client = app.test_client()
    checked = 0
    for rule in app.url_map.iter_rules():
        if not rule.rule.startswith("/api/"):
            continue
        path = rule.rule.replace("<imdb_id>", "tt0468569")
        methods = sorted(rule.methods - {"OPTIONS", "HEAD"})
        for method in methods:
            response = client.open(
                path,
                method="OPTIONS",
                headers={
                    "Origin": "https://moviees.free.je",
                    "Access-Control-Request-Method": method,
                    "Access-Control-Request-Headers": "content-type, x-csrf-token",
                },
            )
            assert response.status_code == 200, (path, method, response.status_code)
            assert response.headers.get("Access-Control-Allow-Origin") == "https://moviees.free.je"
            assert response.headers.get("Access-Control-Allow-Credentials") == "true"
            assert method in response.headers.get("Access-Control-Allow-Methods", "")
            assert "x-csrf-token" in response.headers.get("Access-Control-Allow-Headers", "").lower()
            checked += 1
    assert checked > 0


def test_cross_site_cookie_flags(monkeypatch):
    production = _cors_app(monkeypatch, COOKIE_SECURE="true")
    assert production.config["SESSION_COOKIE_SAMESITE"] == "None"
    assert production.config["SESSION_COOKIE_SECURE"] is True
    assert production.config["SESSION_COOKIE_HTTPONLY"] is True

    development = _cors_app(monkeypatch, COOKIE_SECURE="false")
    assert development.config["SESSION_COOKIE_SAMESITE"] == "Lax"
    assert development.config["SESSION_COOKIE_SECURE"] is False
