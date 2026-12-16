import os
from datetime import datetime
from typing import Any

from pymongo import MongoClient
from pymongo.errors import PyMongoError


class MongoManager:
    def __init__(self):
        self.client = None
        self.db = None

    def init_app(self, app):
        uri = app.config["MONGO_URI"]
        self.client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        self.db = self.client[app.config["MONGO_DB"]]
        try:
            self._ensure_indexes()
        except PyMongoError:
            # The app remains available and routes return explicit database errors;
            # deployment logs should be configured to report connection failures.
            pass

    def _ensure_indexes(self):
        if self.db is None:
            return
        self.db.users.create_index("email", unique=True)
        self.db.sessions.create_index("expires_at", expireAfterSeconds=0)
        self.db.sessions.create_index("token_hash", unique=True)
        self.db.favourites.create_index([("user_id", 1), ("imdb_id", 1)], unique=True)
        self.db.watchlists.create_index([("user_id", 1), ("imdb_id", 1)], unique=True)
        self.db.viewing_history.create_index([("user_id", 1), ("viewed_at", -1)])
        self.db.movie_cache.create_index("imdb_id", unique=True)
        self.db.movie_cache.create_index("expires_at", expireAfterSeconds=0)

    def collection(self, name: str):
        if self.db is None:
            raise RuntimeError("Database is not initialized")
        return self.db[name]


mongo = MongoManager()

