import re
from datetime import datetime, timezone

from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from flask import Blueprint, jsonify, request, session

from ..database import mongo
from ..extensions import limiter
from ..security import (
    clear_session,
    create_session,
    csrf_required,
    get_current_user,
    hash_password,
    login_required,
    password_is_strong,
    verify_password,
)

auth_bp = Blueprint("auth", __name__)
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def public_user(user):
    return {
        "id": str(user["_id"]),
        "name": user["name"],
        "email": user["email"],
    }


@auth_bp.post("/register")
@limiter.limit("5 per minute", override_defaults=True)
@csrf_required
def register():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    confirmation = str(data.get("passwordConfirmation", ""))
    if len(name) < 2 or not EMAIL_PATTERN.match(email):
        return jsonify(error="Enter a valid name and email"), 400
    if password != confirmation:
        return jsonify(error="Passwords do not match"), 400
    if not password_is_strong(password):
        return jsonify(error="Password must be 12+ characters with uppercase, lowercase and a number"), 400
    if mongo.collection("users").find_one({"email": email}):
        return jsonify(error="An account already exists with this email"), 409
    now = datetime.now(timezone.utc)
    try:
        result = mongo.collection("users").insert_one({
            "name": name,
            "email": email,
            "password_hash": hash_password(password),
            "created_at": now,
            "updated_at": now,
        })
    except DuplicateKeyError:
        return jsonify(error="An account already exists with this email"), 409
    create_session(str(result.inserted_id))
    user = mongo.collection("users").find_one({"_id": result.inserted_id})
    return jsonify(user=public_user(user), csrfToken=session["csrf_token"]), 201


@auth_bp.post("/login")
@limiter.limit("10 per minute", override_defaults=True)
@csrf_required
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    user = mongo.collection("users").find_one({"email": email})
    if not user or not verify_password(password, user["password_hash"]):
        return jsonify(error="Email or password is incorrect"), 401
    create_session(str(user["_id"]))
    return jsonify(user=public_user(user), csrfToken=session["csrf_token"])


@auth_bp.post("/logout")
@csrf_required
@login_required
def logout(_user):
    clear_session()
    return jsonify(ok=True)


@auth_bp.get("/me")
def me():
    user = get_current_user()
    if not session.get("csrf_token"):
        session["csrf_token"] = __import__("secrets").token_urlsafe(24)
    if not user:
        return jsonify(user=None, csrfToken=session["csrf_token"])
    return jsonify(user=public_user(user), csrfToken=session.get("csrf_token"))
