from unittest.mock import patch

import pytest

from app import create_app


@pytest.fixture
def client():
    app = create_app({
        "TESTING": True,
        "MONGO_URI": "mongodb://localhost:27017",
        "MONGO_DB": "cinescope_test",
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
