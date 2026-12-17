from flask import Blueprint, jsonify, request

from ..extensions import limiter
from ..services.omdb import OMDbError, get_curated_movies, get_movie, search_movies

movies_bp = Blueprint("movies", __name__)


CURATED = {
    "featured": ["tt0468569", "tt0816692", "tt1375666", "tt0167260"],
    "picks": ["tt0111161", "tt0068646", "tt0108052", "tt0468569", "tt0110912", "tt0137523"],
    "action": ["tt0468569", "tt0133093", "tt0120737", "tt0172495", "tt0372784", "tt0110413"],
    "comedy": ["tt0109830", "tt0129387", "tt0266543", "tt0359950", "tt0118799", "tt0462538"],
    "horror": ["tt0081505", "tt0119164", "tt0185937", "tt8772262", "tt5715874", "tt6644200"],
    "thriller": ["tt0209144", "tt0119174", "tt0407887", "tt0486822", "tt2267998", "tt0114369"],
    "romance": ["tt0110322", "tt0335266", "tt0120338", "tt0147800", "tt0108160", "tt0107048"],
    "scifi": ["tt0816692", "tt0062622", "tt0133093", "tt0816692", "tt0482571", "tt0470752"],
    "topRated": ["tt0111161", "tt0068646", "tt0468569", "tt0071562", "tt0050083", "tt0108052"],
}


@movies_bp.get("/search")
@limiter.limit("60 per minute", override_defaults=True)
def search():
    try:
        data = search_movies(
            request.args.get("title", ""),
            request.args.get("year"),
            request.args.get("type"),
            int(request.args.get("page", 1)),
        )
        return jsonify(data)
    except ValueError:
        return jsonify(error="Invalid page number"), 400
    except OMDbError as error:
        return jsonify(error=error.message), error.status


@movies_bp.get("/<imdb_id>")
@limiter.limit("600 per hour", override_defaults=True)
def details(imdb_id):
    try:
        return jsonify(get_movie(imdb_id))
    except OMDbError as error:
        return jsonify(error=error.message), error.status


@movies_bp.get("/curated")
@limiter.limit("600 per hour", override_defaults=True)
def curated():
    section = request.args.get("section", "")
    if section not in CURATED:
        return jsonify(error="Unknown curated section"), 400
    try:
        return jsonify(get_curated_movies(section, CURATED[section]))
    except OMDbError as error:
        return jsonify(error=error.message), error.status
