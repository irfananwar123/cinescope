import logging
import os
from datetime import timedelta

from flask import Flask, jsonify, request
from flask_cors import CORS

from .database import mongo
from .extensions import limiter
from .routes.auth import auth_bp
from .routes.movies import movies_bp
from .routes.user import user_bp

logger = logging.getLogger(__name__)

# These origins are always allowed: local Vite development and the current
# production frontend. FRONTEND_ORIGIN may add more origins (for example an
# older Cloudflare Pages URL) but never removes these, so a stale deployment
# environment variable cannot lock the frontend out.
DEFAULT_FRONTEND_ORIGINS = ("http://localhost:5173", "https://moviees.free.je")


def _frontend_origins():
    configured = os.getenv("FRONTEND_ORIGIN", "")
    origins = list(DEFAULT_FRONTEND_ORIGINS)
    for origin in configured.split(","):
        origin = origin.strip().rstrip("/")
        if origin and origin not in origins:
            origins.append(origin)
    return origins


def create_app(test_config=None):
    app = Flask(__name__)
    frontend_origins = _frontend_origins()
    cookie_secure = os.getenv("COOKIE_SECURE", "false").lower() == "true"
    app.config.update(
        SECRET_KEY=os.getenv("SECRET_KEY", "development-only-change-me"),
        MONGO_URI=os.getenv("MONGO_URI", "mongodb://localhost:27017"),
        MONGO_DB=os.getenv("MONGO_DB", "cinescope"),
        OMDB_API_KEY=os.getenv("OMDB_API_KEY", ""),
        FRONTEND_ORIGIN=frontend_origins,
        COOKIE_SECURE=cookie_secure,
        SESSION_COOKIE_HTTPONLY=True,
        # The browser calls Render from moviees.free.je, which is a different
        # site. Cookies must be SameSite=None; Secure for that request to carry
        # the session. Local HTTP development keeps the stricter Lax default.
        SESSION_COOKIE_SAMESITE="None" if cookie_secure else "Lax",
        SESSION_COOKIE_SECURE=cookie_secure,
        PERMANENT_SESSION_LIFETIME=timedelta(days=7),
        MAX_CONTENT_LENGTH=16 * 1024,
    )
    if test_config:
        app.config.update(test_config)

    limiter.init_app(app)
    CORS(app, resources={r"/api/*": {"origins": app.config["FRONTEND_ORIGIN"]}},
         supports_credentials=True)
    mongo.init_app(app)

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(movies_bp, url_prefix="/api/movies")
    app.register_blueprint(user_bp, url_prefix="/api/user")

    @app.after_request
    def security_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = "default-src 'self'; img-src 'self' data: https://m.media-amazon.com; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'"
        return response

    @app.get("/api/health")
    def health():
        return jsonify(status="ok")

    @app.errorhandler(413)
    def too_large(_error):
        return jsonify(error="Request is too large"), 413

    @app.errorhandler(429)
    def rate_limited(error):
        logger.warning(
            "CineScope request rate limit exceeded path=%s description=%s",
            request.path,
            error.description,
        )
        return jsonify(error="Too many requests"), 429

    return app
