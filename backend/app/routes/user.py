from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

from ..database import mongo
from ..security import csrf_required, login_required

user_bp = Blueprint("user", __name__)


def _movie_payload(imdb_id):
    cached = mongo.collection("movie_cache").find_one({"imdb_id": imdb_id})
    return cached["data"] if cached else {"imdbId": imdb_id}


@user_bp.get("/favorites")
@login_required
def favorites(user):
    rows = mongo.collection("favourites").find({"user_id": str(user["_id"])})
    return jsonify(items=[_movie_payload(row["imdb_id"]) for row in rows])


@user_bp.post("/favorites")
@csrf_required
@login_required
def add_favorite(user):
    imdb_id = str((request.get_json(silent=True) or {}).get("imdbId", "")).strip()
    if not imdb_id.startswith("tt"):
        return jsonify(error="Invalid IMDb ID"), 400
    mongo.collection("favourites").update_one(
        {"user_id": str(user["_id"]), "imdb_id": imdb_id},
        {"$setOnInsert": {"created_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return jsonify(ok=True), 201


@user_bp.delete("/favorites/<imdb_id>")
@csrf_required
@login_required
def remove_favorite(user, imdb_id):
    mongo.collection("favourites").delete_one({"user_id": str(user["_id"]), "imdb_id": imdb_id})
    return jsonify(ok=True)


@user_bp.get("/watchlist")
@login_required
def watchlist(user):
    rows = mongo.collection("watchlists").find({"user_id": str(user["_id"])})
    return jsonify(items=[_movie_payload(row["imdb_id"]) for row in rows])


@user_bp.post("/watchlist")
@csrf_required
@login_required
def add_watchlist(user):
    imdb_id = str((request.get_json(silent=True) or {}).get("imdbId", "")).strip()
    if not imdb_id.startswith("tt"):
        return jsonify(error="Invalid IMDb ID"), 400
    mongo.collection("watchlists").update_one(
        {"user_id": str(user["_id"]), "imdb_id": imdb_id},
        {"$setOnInsert": {"created_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return jsonify(ok=True), 201


@user_bp.delete("/watchlist/<imdb_id>")
@csrf_required
@login_required
def remove_watchlist(user, imdb_id):
    mongo.collection("watchlists").delete_one({"user_id": str(user["_id"]), "imdb_id": imdb_id})
    return jsonify(ok=True)


@user_bp.post("/history")
@csrf_required
@login_required
def record_history(user):
    data = request.get_json(silent=True) or {}
    imdb_id = str(data.get("imdbId", "")).strip()
    if not imdb_id.startswith("tt"):
        return jsonify(error="Invalid IMDb ID"), 400
    mongo.collection("viewing_history").insert_one({
        "user_id": str(user["_id"]),
        "imdb_id": imdb_id,
        "viewed_at": datetime.now(timezone.utc),
    })
    return jsonify(ok=True), 201


@user_bp.get("/history")
@login_required
def history(user):
    rows = mongo.collection("viewing_history").aggregate([
        {"$match": {"user_id": str(user["_id"])}},
        {"$sort": {"viewed_at": -1}},
        {"$group": {"_id": "$imdb_id", "viewed_at": {"$first": "$viewed_at"}}},
        {"$limit": 20},
    ])
    return jsonify(items=[_movie_payload(row["_id"]) for row in rows])
