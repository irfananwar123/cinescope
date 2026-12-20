from flask import Blueprint, jsonify, request

from ..extensions import limiter
from ..services.omdb import OMDbError, get_curated_movies, get_movie, search_movies

movies_bp = Blueprint("movies", __name__)


CURATED = {
    "featured": ["tt0468569", "tt0816692", "tt1375666", "tt0167260"],
    "picks": ["tt0111161", "tt0068646", "tt0108052", "tt0468569", "tt0110912", "tt0137523"],
    "topRated": ["tt0111161", "tt0068646", "tt0468569", "tt0071562", "tt0050083", "tt0108052"],
    "action": ["tt0468569", "tt0133093", "tt0120737", "tt0172495", "tt0372784", "tt0110413"],
    "adventure": ["tt0120737", "tt0167260", "tt0082971", "tt0454876", "tt1375666", "tt0114709"],
    "animation": ["tt0114709", "tt0910970", "tt0382932", "tt0110357", "tt2948356", "tt2380307"],
    "biography": ["tt0268978", "tt1504320", "tt2084970", "tt1285016", "tt1727824", "tt15398776"],
    "bollywood": ["tt1187043", "tt5074352", "tt0169102", "tt0073707", "tt2338151", "tt3863552"],
    "comedy": ["tt0109830", "tt0129387", "tt0266543", "tt0359950", "tt0118799", "tt0462538"],
    "crime": ["tt0068646", "tt0110912", "tt0099685", "tt0102926", "tt0114369", "tt0209144"],
    "documentary": ["tt0347149", "tt0427312", "tt7775622", "tt5895028"],
    "drama": ["tt0111161", "tt0108052", "tt0137523", "tt0071562", "tt0050083", "tt0118799"],
    "family": ["tt0114709", "tt0241527", "tt0317219", "tt0910970", "tt2380307", "tt2948356"],
    "fantasy": ["tt0120737", "tt0167260", "tt0241527", "tt0087332", "tt0119116", "tt0454876"],
    "hollywood": ["tt0111161", "tt0068646", "tt0468569", "tt1375666", "tt0816692", "tt0137523"],
    "horror": ["tt0081505", "tt0119164", "tt0185937", "tt8772262", "tt5715874", "tt6644200"],
    "mystery": ["tt0209144", "tt0114369", "tt2267998", "tt0167404", "tt1130884", "tt1375666"],
    "romance": ["tt0110322", "tt0335266", "tt0120338", "tt0147800", "tt0108160", "tt0107048"],
    "scifi": ["tt0816692", "tt0062622", "tt0133093", "tt0088763", "tt0482571", "tt0470752"],
    "thriller": ["tt0209144", "tt0119174", "tt0407887", "tt0486822", "tt2267998", "tt0114369"],
    "war": ["tt0120815", "tt5013056", "tt0093058", "tt0078788", "tt8579674", "tt0108052"],
    "western": ["tt0064116", "tt0060196", "tt0105695", "tt1853728", "tt1403865", "tt0049730"],
    "world": ["tt6751668", "tt0245429", "tt0317248", "tt0211915", "tt0457430", "tt1675434"],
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
