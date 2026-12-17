import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

import bcrypt
from flask import request, session
from bson import ObjectId

from .database import mongo


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), password_hash.encode())
    except (TypeError, ValueError):
        return False


def password_is_strong(password: str) -> bool:
    encoded = password.encode()
    return (
        len(password) >= 12
        and len(encoded) <= 72
        and any(c.islower() for c in password)
        and any(c.isupper() for c in password)
        and any(c.isdigit() for c in password)
    )


def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    mongo.collection("sessions").insert_one({
        "token_hash": token_hash,
        "user_id": user_id,
        "expires_at": datetime.now(timezone.utc) + timedelta(days=7),
        "created_at": datetime.now(timezone.utc),
    })
    session.permanent = True
    session["session_token"] = token
    session["csrf_token"] = secrets.token_urlsafe(24)
    return token


def get_current_user():
    token = session.get("session_token")
    if not token:
        return None
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    record = mongo.collection("sessions").find_one({"token_hash": token_hash})
    if not record:
        return None
    if record["expires_at"].replace(tzinfo=timezone.utc) <= datetime.now(timezone.utc):
        mongo.collection("sessions").delete_one({"_id": record["_id"]})
        return None
    user_id = record["user_id"]
    if isinstance(user_id, str):
        user_id = ObjectId(user_id)
    return mongo.collection("users").find_one({"_id": user_id})


def clear_session():
    token = session.pop("session_token", None)
    if token:
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        mongo.collection("sessions").delete_one({"token_hash": token_hash})
    session.pop("csrf_token", None)


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        user = get_current_user()
        if not user:
            return {"error": "Authentication required"}, 401
        return view(user, *args, **kwargs)
    return wrapped


def csrf_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            supplied = request.headers.get("X-CSRF-Token", "")
            expected = session.get("csrf_token", "")
            if not supplied or not expected or not secrets.compare_digest(supplied, expected):
                return {"error": "Invalid CSRF token"}, 403
        return view(*args, **kwargs)
    return wrapped
