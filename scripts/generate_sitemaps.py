#!/usr/bin/env python3
"""Generate the CineScope XML sitemaps from the real catalogue.

The backend CURATED catalogue is the source of truth for both the browse
collections and the movie detail URLs, so the sitemaps cannot advertise pages
that do not exist.

Usage:
  python scripts/generate_sitemaps.py          # write the sitemap files
  python scripts/generate_sitemaps.py --check  # fail if the files are stale
"""

from __future__ import annotations

import argparse
import ast
import sys
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
MOVIES_PY = ROOT / "backend" / "app" / "routes" / "movies.py"
PUBLIC_DIR = ROOT / "frontend" / "public"
SITE = "https://moviees.free.je"

STATIC_PAGES = [
    "/",
    "/search",
    "/search?type=movie",
    "/search?type=series",
    "/genres",
    "/about",
    "/privacy",
    "/terms",
]


def read_curated() -> dict[str, list[str]]:
    if not MOVIES_PY.is_file():
        raise SystemExit(f"Catalogue not found: {MOVIES_PY}")
    tree = ast.parse(MOVIES_PY.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and any(
            isinstance(target, ast.Name) and target.id == "CURATED"
            for target in node.targets
        ):
            curated = ast.literal_eval(node.value)
            if not isinstance(curated, dict):
                break
            return curated
    raise SystemExit("Could not read the CURATED catalogue from backend/app/routes/movies.py")


def url_entry(loc: str, image: bool = False) -> str:
    lines = [f"  <url><loc>{escape(loc)}</loc></url>"]
    if image:
        lines = [
            "  <url>",
            f"    <loc>{escape(loc)}</loc>",
            "    <image:image>",
            f"      <image:loc>{escape(loc)}logo.svg</image:loc>",
            "      <image:title>CineScope</image:title>",
            "    </image:image>",
            "  </url>",
        ]
    return "\n".join(lines)


def build_files(curated: dict[str, list[str]]) -> tuple[dict[str, str], int, int]:
    page_urls = [f"{SITE}{path}" for path in STATIC_PAGES]
    page_urls += [f"{SITE}/browse?tag={section}" for section in curated]
    movie_ids = sorted({imdb_id for ids in curated.values() for imdb_id in ids})
    movie_urls = [f"{SITE}/movie/{imdb_id}" for imdb_id in movie_ids]

    pages = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
        url_entry(f"{SITE}/", image=True),
    ]
    pages += [url_entry(url) for url in page_urls[1:]]
    pages.append("</urlset>")

    movies = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    movies += [url_entry(url) for url in movie_urls]
    movies.append("</urlset>")

    index = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        f"  <sitemap><loc>{SITE}/sitemap-pages.xml</loc></sitemap>",
        f"  <sitemap><loc>{SITE}/sitemap-movies.xml</loc></sitemap>",
        "</sitemapindex>",
    ]

    return {
        "sitemap.xml": "\n".join(index) + "\n",
        "sitemap-pages.xml": "\n".join(pages) + "\n",
        "sitemap-movies.xml": "\n".join(movies) + "\n",
    }, len(page_urls), len(movie_urls)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Fail if the committed sitemaps are stale")
    args = parser.parse_args()

    curated = read_curated()
    files, page_count, movie_count = build_files(curated)
    stale = [
        name
        for name, content in files.items()
        if not (PUBLIC_DIR / name).is_file()
        or (PUBLIC_DIR / name).read_text(encoding="utf-8") != content
    ]

    if args.check:
        if stale:
            print(
                "::error::Sitemaps are stale: "
                + ", ".join(stale)
                + ". Run python scripts/generate_sitemaps.py and commit the result.",
                file=sys.stderr,
            )
            return 1
        print(f"Sitemaps are current ({page_count} pages, {movie_count} movie URLs).")
        return 0

    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    for name, content in files.items():
        (PUBLIC_DIR / name).write_text(content, encoding="utf-8", newline="\n")
        print(f"Wrote {PUBLIC_DIR / name}")
    print(f"Generated {page_count} page URLs and {movie_count} movie URLs.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
