import logging
import re

from pymongo import MongoClient
from pymongo.errors import PyMongoError


logger = logging.getLogger(__name__)


def _safe_exception_message(error):
    message = str(error)
    message = re.sub(
        r"mongodb(?:\+srv)?://[^\s]+",
        "[REDACTED_MONGO_URI]",
        message,
        flags=re.IGNORECASE,
    )
    message = re.sub(
        r"(?i)(password|api[_-]?key|secret|token|credential)(\s*[=:]\s*)([^\s,;]+)",
        r"\1\2[REDACTED]",
        message,
    )
    return " ".join(message.split())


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
        except PyMongoError as error:
            logger.warning(
                "MongoDB index initialization failed "
                "stage=index_initialization exception_class=%s exception_message=%s",
                type(error).__name__,
                _safe_exception_message(error),
            )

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
        self.db.curated_id_cache.create_index("section", unique=True)
        self.db.curated_id_cache.create_index("expires_at", expireAfterSeconds=0)
        self.db.curated_cache.create_index("section", unique=True)
        self.db.curated_cache.create_index("expires_at", expireAfterSeconds=0)
        self.db.search_cache.create_index("cache_key", unique=True)
        self.db.search_cache.create_index("expires_at", expireAfterSeconds=0)

    def collection(self, name: str):
        if self.db is None:
            raise RuntimeError("Database is not initialized")
        return self.db[name]


mongo = MongoManager()

