"""Metadata lookup by barcode (ISBN/EAN/UPC) or by title, from free public APIs.

Keyless sources: Open Library, BnF, Google Books (best with a key), Discogs (faster with a token),
MusicBrainz, iTunes, MyBluray, UPCitemdb (100 req/day), Open Products Facts.
Optional keys (env): TMDB_API_KEY (films/séries), SCANDEX_TOKEN (jeux vidéo par code-barres),
RAWG_API_KEY (jeux vidéo par titre), BGG_TOKEN (jeux de société), GOOGLE_BOOKS_API_KEY.
"""
import asyncio
import html
import logging
import os
import re
import xml.etree.ElementTree as ET

import httpx

from . import db

log = logging.getLogger("billybrary.lookup")

HEADERS = {"User-Agent": "home-catalog/1.0 (self-hosted media catalog)"}
TIMEOUT = httpx.Timeout(15.0, connect=5.0)

LANGS = {
    "fr": "Français", "fre": "Français", "fra": "Français", "en": "Anglais", "eng": "Anglais",
    "de": "Allemand", "ger": "Allemand", "es": "Espagnol", "spa": "Espagnol", "it": "Italien",
    "ita": "Italien", "ja": "Japonais", "jpn": "Japonais", "nl": "Néerlandais", "dut": "Néerlandais",
    "pt": "Portugais", "por": "Portugais",
}


# API keys: pasted in the app (stored in the database) or set in .env. The app value wins.
API_KEYS = {
    "TMDB_API_KEY": {"label": "Films & séries (TMDB)", "service": "TMDB", "url": "https://www.themoviedb.org/settings/api",
                     "help": "Clé API (v3) ou jeton de lecture (v4)"},
    "SCANDEX_TOKEN": {"label": "Jeux vidéo par code-barres (ScanDex)", "service": "ScanDex",
                      "url": "https://scandex.gamery.app/documentation/",
                      "help": "Jeton d’accès de ton compte ScanDex (accès anticipé sur invitation). Le code-barres donne le jeu et sa plateforme ; RAWG complète la fiche"},
    "RAWG_API_KEY": {"label": "Jeux vidéo par titre (RAWG)", "service": "RAWG", "url": "https://rawg.io/apidocs",
                     "help": "Clé API : recherche par titre, jaquette, année et genres"},
    "BGG_TOKEN": {"label": "Jeux de société (BoardGameGeek)", "service": "BoardGameGeek", "url": "https://boardgamegeek.com/applications",
                  "help": "Jeton d’application"},
    "DISCOGS_TOKEN": {"label": "CD (Discogs, optionnel)", "service": "Discogs", "url": "https://www.discogs.com/settings/developers",
                      "help": "Jeton personnel (« Generate new token »). Discogs marche sans, mais le jeton accélère les recherches (60 par minute au lieu de 25)"},
    "GOOGLE_BOOKS_API_KEY": {"label": "Livres (Google Books, optionnel)", "service": "Google Books", "url": "https://console.cloud.google.com/apis/library/books.googleapis.com",
                             "help": "Clé API Google Cloud (API Books activée)"},
}


def stored_key(name):
    with db.connect() as c:
        return db.get_setting(c, f"key:{name}") or None


def key(name):
    return stored_key(name) or os.environ.get(name) or None


def keys_status():
    return {
        "tmdb": bool(key("TMDB_API_KEY")),
        "scandex": bool(key("SCANDEX_TOKEN")),
        "rawg": bool(key("RAWG_API_KEY")),
        "bgg": bool(key("BGG_TOKEN")),
        "discogs": bool(key("DISCOGS_TOKEN")),
        "google_books": bool(key("GOOGLE_BOOKS_API_KEY")),
    }


def mask(value):
    return f"••••{value[-4:]}" if value and len(value) > 8 else "••••"


def keys_overview():
    out = []
    for name, info in API_KEYS.items():
        app_value, env_value = stored_key(name), os.environ.get(name) or None
        value = app_value or env_value
        out.append({"name": name, **info, "configured": bool(value), "masked": mask(value) if value else None,
                    "source": "app" if app_value else ("env" if env_value else None)})
    return out


def clean_key(name, value):
    """Tolerate what people paste: quotes, spaces, 'TMDB_API_KEY=…', 'Bearer …'."""
    v = str(value or "").strip().strip("'\"").strip()
    v = re.sub(rf"^{re.escape(name)}\s*=\s*", "", v).strip().strip("'\"")
    return re.sub(r"^(?:Bearer\s+|Discogs\s+token\s*=\s*)", "", v, flags=re.I).strip()


async def check_key(name, value):
    """Ask the provider whether the key works. Returns (ok, message); ok is None when the service is unreachable."""
    tests = {
        "TMDB_API_KEY": lambda c: c.get("https://api.themoviedb.org/3/configuration",
                                         **({"headers": {"Authorization": f"Bearer {value}"}} if value.startswith("eyJ")
                                            else {"params": {"api_key": value}})),
        "SCANDEX_TOKEN": lambda c: scandex_get(c, "0711719577966", value),  # the documentation's example barcode
        "RAWG_API_KEY": lambda c: c.get("https://api.rawg.io/api/games", params={"page_size": 1, "key": value}),
        "BGG_TOKEN": lambda c: c.get("https://boardgamegeek.com/xmlapi2/thing", params={"id": 13},
                                     headers={"Authorization": f"Bearer {value}"}),
        "DISCOGS_TOKEN": lambda c: c.get("https://api.discogs.com/oauth/identity",
                                         headers={"Authorization": f"Discogs token={value}"}),
        "GOOGLE_BOOKS_API_KEY": lambda c: c.get("https://www.googleapis.com/books/v1/volumes",
                                                params={"q": "isbn:9782070612758", "maxResults": 1, "key": value}),
    }
    service = API_KEYS[name]["service"]
    try:
        async with _client() as client:
            r = await tests[name](client)
    except httpx.HTTPError:
        return None, f"Impossible de joindre {service} pour le moment."
    if r.status_code in (200, 202) or (name == "SCANDEX_TOKEN" and r.status_code == 404):  # 404: barcode unknown
        return True, f"Clé valide : {service} répond."
    if r.status_code in (400, 401, 403):
        try:
            body = r.json()
            error = body.get("error")  # {"message": …} (Google) or a plain string (ScanDex)
            detail = body.get("status_message") or (error.get("message") if isinstance(error, dict) else error) \
                or body.get("detail") or body.get("message")
        except (ValueError, AttributeError):
            detail = None
        return False, f"Clé refusée par {service}" + (f" : {detail}" if detail else ".")
    if r.status_code == 429:
        return True, f"Clé reconnue, mais le quota de {service} est atteint pour l’instant."
    return None, f"Réponse inattendue de {service} (HTTP {r.status_code})."


# ---------------------------------------------------------------- helpers

def year_of(text):
    m = re.search(r"\b(1[5-9]\d\d|20\d\d)\b", str(text or ""))
    return int(m.group(1)) if m else None


def strip_html(text):
    if not text:
        return None
    text = re.sub(r"<br\s*/?>|</p>", "\n", text)
    return html.unescape(re.sub(r"<[^>]+>", "", text)).strip() or None


def lang(code):
    return LANGS.get((code or "").lower(), code) or None


def isbn13(code):
    """Return the ISBN-13 for a book barcode, else None."""
    c = re.sub(r"[^0-9Xx]", "", code or "").upper()
    if len(c) == 13 and c[:3] in ("978", "979") and c.isdigit():
        return c
    if len(c) == 10 and c[:9].isdigit():
        total = sum((10 - i) * (10 if ch == "X" else int(ch)) for i, ch in enumerate(c))
        if total % 11 == 0:
            core = "978" + c[:9]
            check = (10 - sum((1 if i % 2 == 0 else 3) * int(d) for i, d in enumerate(core)) % 10) % 10
            return core + str(check)
    return None


VARIOUS_ARTISTS = "Artistes divers"  # compilations, whatever the source calls them ("Various", "Various Artists")


def candidate(media_type, title, source, **fields):
    data = {"media_type": media_type, "title": (title or "").strip(), "source": source}
    data.update({k: v for k, v in fields.items() if v not in (None, "", [])})
    if media_type == "music" and str(data.get("creators", "")).strip().lower() in ("various", "various artists"):
        data["creators"] = VARIOUS_ARTISTS
    return data


def merge(results):
    """First non-empty value per field wins."""
    out = {}
    for r in results:
        for k, v in r.items():
            if k not in out and v not in (None, ""):
                out[k] = v
    out["source"] = " + ".join(dict.fromkeys(r["source"] for r in results))
    return out


async def get(client, url, **kw):
    try:
        r = await client.get(url, **kw)
        if r.status_code == 503:  # MusicBrainz & co. rate limit (1 req/s): retry once
            await asyncio.sleep(1.2)
            r = await client.get(url, **kw)
        return r if r.status_code == 200 else None
    except httpx.HTTPError:
        return None


async def safe(coro):
    try:
        return await coro
    except Exception:  # one broken provider must not break the lookup
        return []


# ---------------------------------------------------------------- books

def _google_item(v):
    info = v.get("volumeInfo", {})
    ids = {i.get("type"): i.get("identifier") for i in info.get("industryIdentifiers", [])}
    img = (info.get("imageLinks") or {})
    cover = img.get("thumbnail") or img.get("smallThumbnail")
    if cover:
        cover = cover.replace("http://", "https://").replace("&edge=curl", "")
    return candidate(
        "book", info.get("title"), "Google Books",
        subtitle=info.get("subtitle"), creators=", ".join(info.get("authors", [])),
        publisher=info.get("publisher"), year=year_of(info.get("publishedDate")),
        barcode=ids.get("ISBN_13"), description=strip_html(info.get("description")),
        pages=info.get("pageCount"), genre=(info.get("categories") or [None])[0],
        language=lang(info.get("language")), cover=cover, source_url=info.get("infoLink"),
    )


async def google_books(client, query, limit=8):
    params = {"q": query, "maxResults": limit, "printType": "books"}
    if key("GOOGLE_BOOKS_API_KEY"):
        params["key"] = key("GOOGLE_BOOKS_API_KEY")
    r = await get(client, "https://www.googleapis.com/books/v1/volumes", params=params)
    return [_google_item(v) for v in (r.json().get("items", []) if r else [])]


async def openlibrary_isbn(client, isbn):
    r = await get(client, "https://openlibrary.org/api/books",
                  params={"bibkeys": f"ISBN:{isbn}", "jscmd": "data", "format": "json"})
    b = (r.json() if r else {}).get(f"ISBN:{isbn}")
    if not b:
        return []
    cover = (b.get("cover") or {})
    return [candidate(
        "book", b.get("title"), "Open Library",
        subtitle=b.get("subtitle"), creators=", ".join(a["name"] for a in b.get("authors", [])),
        publisher=(b.get("publishers") or [{}])[0].get("name"), year=year_of(b.get("publish_date")),
        barcode=isbn, pages=b.get("number_of_pages"),
        cover=cover.get("large") or cover.get("medium"), source_url=b.get("url"),
    )]


async def openlibrary_search(client, query, limit=8):
    r = await get(client, "https://openlibrary.org/search.json", params={
        "q": query, "limit": limit,
        "fields": "key,title,subtitle,author_name,first_publish_year,publisher,cover_i,number_of_pages_median",
    })
    out = []
    for d in (r.json().get("docs", []) if r else []):
        out.append(candidate(
            "book", d.get("title"), "Open Library",
            subtitle=d.get("subtitle"), creators=", ".join(d.get("author_name", [])[:3]),
            publisher=(d.get("publisher") or [None])[0], year=d.get("first_publish_year"),
            pages=d.get("number_of_pages_median"),
            cover=f"https://covers.openlibrary.org/b/id/{d['cover_i']}-L.jpg" if d.get("cover_i") else None,
            source_url=f"https://openlibrary.org{d['key']}" if d.get("key") else None,
        ))
    return out


def _bnf_person(raw):
    """'Saint-Exupéry, Antoine de (1900-1944). Auteur du texte' -> 'Antoine de Saint-Exupéry'."""
    name = re.split(r"\s*\(|\.\s", raw)[0].strip()
    if ", " in name:
        last, first = name.split(", ", 1)
        name = f"{first} {last}"
    return name


async def bnf_isbn(client, isbn):
    r = await get(client, "https://catalogue.bnf.fr/api/SRU", params={
        "version": "1.2", "operation": "searchRetrieve", "recordSchema": "dublincore",
        "query": f'bib.isbn adj "{isbn}"', "maximumRecords": "1",
    })
    if not r:
        return []
    ns = {"dc": "http://purl.org/dc/elements/1.1/"}
    root = ET.fromstring(r.content)
    rec = root.find(".//{http://www.openarchives.org/OAI/2.0/oai_dc/}dc")
    if rec is None:
        return []

    def all_(tag):
        return [e.text.strip() for e in rec.findall(f"dc:{tag}", ns) if e.text]

    title = (all_("title") or [""])[0].split(" / ")[0]
    title, _, subtitle = title.partition(" : ")
    creators = [c for c in all_("creator") if "Auteur" in c] or all_("creator")
    ark = next((i.split("catalogue.bnf.fr/")[1] for i in all_("identifier") if "ark:" in i), None)
    fmt = " ".join(all_("format"))
    pages = re.search(r"(\d+)\s*p\.", fmt)
    return [candidate(
        "book", title, "BnF",
        subtitle=subtitle or None, creators=", ".join(_bnf_person(c) for c in creators[:3]),
        publisher=re.sub(r"\s*\(.*?\)", "", (all_("publisher") or [""])[0]) or None,
        year=year_of((all_("date") or [""])[0]), barcode=isbn,
        pages=int(pages.group(1)) if pages else None, language=lang((all_("language") or [""])[0]),
        cover=f"https://catalogue.bnf.fr/couverture?&appName=NE&idArk={ark}&couverture=1" if ark else None,
        source_url=f"https://catalogue.bnf.fr/{ark}" if ark else None,
    )]


async def books_by_isbn(client, isbn):
    google, ol, bnf = await asyncio.gather(
        safe(google_books(client, f"isbn:{isbn}", 1)), safe(openlibrary_isbn(client, isbn)),
        safe(bnf_isbn(client, isbn)))
    found = [*google[:1], *ol, *bnf]
    if not found:
        return []
    best = merge(found)
    # Cover preference: Open Library large > Google (small but reliable) > BnF.
    best["cover"] = next((r["cover"] for r in [*ol, *google[:1], *bnf] if r.get("cover")), None)
    best["barcode"] = isbn
    return [best]


# ---------------------------------------------------------------- music

MB_FORMATS = {"CD": "CD", '12" Vinyl': "Vinyle", "Vinyl": "Vinyle", '7" Vinyl': "Vinyle 45T",
              "Cassette": "Cassette", "Digital Media": "Numérique", "DVD": "DVD", "SACD": "SACD"}


async def _caa_cover(client, mbid):
    url = f"https://coverartarchive.org/release/{mbid}/front-500"
    try:
        r = await client.head(url, follow_redirects=False)
        return url if r.status_code in (200, 302, 307) else None
    except httpx.HTTPError:
        return None


async def musicbrainz(client, query, limit=6):
    r = await get(client, "https://musicbrainz.org/ws/2/release/",
                  params={"query": query, "fmt": "json", "limit": limit})
    releases = r.json().get("releases", []) if r else []
    covers = await asyncio.gather(*(_caa_cover(client, rel["id"]) for rel in releases))
    out = []
    for rel, cover in zip(releases, covers):
        artists = "".join(a.get("name", "") + a.get("joinphrase", "") for a in rel.get("artist-credit", []))
        media = rel.get("media") or [{}]
        label = ((rel.get("label-info") or [{}])[0].get("label") or {}).get("name")
        fmt = media[0].get("format")
        out.append(candidate(
            "music", rel.get("title"), "MusicBrainz",
            creators=artists, publisher=label, year=year_of(rel.get("date")),
            barcode=rel.get("barcode"), format=MB_FORMATS.get(fmt, fmt),
            subtitle=rel.get("disambiguation"), cover=cover,
            description=f"{rel.get('track-count')} pistes" if rel.get("track-count") else None,
            source_url=f"https://musicbrainz.org/release/{rel['id']}",
        ))
    return out


async def itunes_albums(client, term, limit=6):
    r = await get(client, "https://itunes.apple.com/search",
                  params={"term": term, "entity": "album", "country": "fr", "limit": limit})
    out = []
    for a in (r.json().get("results", []) if r else []):
        art = a.get("artworkUrl100")
        out.append(candidate(
            "music", a.get("collectionName"), "iTunes",
            creators=a.get("artistName"), year=year_of(a.get("releaseDate")),
            genre=a.get("primaryGenreName"), cover=art.replace("100x100bb", "600x600bb") if art else None,
            description=f"{a.get('trackCount')} pistes" if a.get("trackCount") else None,
            source_url=a.get("collectionViewUrl"),
        ))
    return out


DISCOGS = "https://api.discogs.com"
DISCOGS_FORMATS = {"Vinyl": "Vinyle", "Box Set": "Coffret", "File": "Numérique"}
DISCOGS_HIT_FIELDS = ("id", "master_id", "title", "year", "label", "format", "genre", "style", "barcode",
                      "cover_image", "uri", "community")


async def discogs_get(client, path, **params):
    """Discogs works without a token (25 requests a minute, no images in search results); a token gives 60."""
    token = key("DISCOGS_TOKEN")
    r = await get(client, DISCOGS + path, params=params,
                  headers={"Authorization": f"Discogs token={token}"} if token else {})
    return r.json() if r else None


async def discogs_record(client, kind, rid):
    """A release (one pressing: label, format, barcode) or a master (the album: original year), trimmed and
    cached since they hardly change. Both carry artists, tracklist, genres and a cover."""
    cache_key = f"discogs:{kind}:{rid}"
    rec = db.cache_get(cache_key)
    if rec is None or (kind == "master" and "main_release" not in rec):  # cached before main_release was kept
        raw = await discogs_get(client, f"/{kind}s/{rid}")
        if not raw:
            return None
        rec = {k: raw.get(k) for k in ("id", "title", "year", "released", "genres", "styles", "uri")}
        rec.update(
            artists=[{k: a.get(k) for k in ("name", "anv", "join")} for a in raw.get("artists") or []],
            tracklist=[{k: t.get(k) for k in ("position", "type_", "title", "duration")} for t in raw.get("tracklist") or []],
            cover=next((i["uri"] for i in sorted(raw.get("images") or [], key=lambda i: i.get("type") != "primary")
                        if i.get("uri")), None),
        )
        if kind == "release":
            rec.update(
                master_id=raw.get("master_id"),
                labels=[{"name": lb.get("name")} for lb in (raw.get("labels") or [])[:1]],
                formats=[{k: f.get(k) for k in ("name", "qty")} for f in raw.get("formats") or []],
                barcodes=[i.get("value") for i in raw.get("identifiers") or [] if i.get("type") == "Barcode"])
        else:
            rec["main_release"] = raw.get("main_release")
        db.cache_set(cache_key, rec, days=180)
    return rec


def _from_search(r):
    """Record rebuilt from a search hit: the base that details complete (or replace when rate-limited)."""
    artist, _, album = (r.get("title") or "").partition(" - ")
    cover = r.get("cover_image") or ""
    formats = r.get("format") or []
    return {"id": r.get("id"), "master_id": r.get("master_id"), "title": album or artist,
            "artists": [{"name": artist}] if album else [], "year": _int(r.get("year")),
            "labels": [{"name": lb} for lb in (r.get("label") or [])[:1]],
            "formats": [{"name": "CD" if "CD" in formats else formats[0], "qty": "1"}] if formats else [],
            "genres": r.get("genre"), "styles": r.get("style"), "barcodes": r.get("barcode") or [],
            "cover": cover if cover.startswith("http") and not cover.endswith("spacer.gif") else None,
            "uri": f"https://www.discogs.com{r['uri']}" if str(r.get("uri", "")).startswith("/") else r.get("uri")}


def _dname(name):
    """'Nirvana (2)' -> 'Nirvana' (Discogs homonym suffix); 'Various' -> 'Artistes divers'."""
    name = re.sub(r"\s*\(\d+\)$", "", (name or "").rstrip("*").strip())
    return VARIOUS_ARTISTS if name == "Various" else name


def _seconds(duration):
    parts = [int(p) for p in re.findall(r"\d+", duration or "")]
    return sum(p * 60 ** i for i, p in enumerate(reversed(parts))) if 1 < len(parts) < 4 else 0


def discogs_candidate(rec, barcode=None, pressed=None):
    """rec: merged search hit + release or master details. pressed: year of this pressing, when it is a later one."""
    artists = rec.get("artists") or []
    creators = ""
    for i, a in enumerate(artists):
        creators += _dname(a.get("anv") or a.get("name"))
        if i < len(artists) - 1:
            join = (a.get("join") or ",").strip()
            creators += ", " if join in ("", ",") else f" {join} "
    fmt = " + ".join(
        (f"{f['qty']} × " if str(f.get("qty") or "1") != "1" else "") + DISCOGS_FORMATS.get(f["name"], f["name"])
        for f in rec.get("formats") or [] if f.get("name"))
    lines = [f"— {t['title']} —" if t.get("type_") == "heading" else
             f"{t['position'] + '. ' if t.get('position') else ''}{t['title']}{' (' + t['duration'] + ')' if t.get('duration') else ''}"
             for t in rec.get("tracklist") or [] if t.get("title")]
    total = sum(_seconds(t.get("duration")) for t in rec.get("tracklist") or [] if t.get("type_") != "heading")
    code = barcode or next((re.sub(r"\D", "", b) for b in rec.get("barcodes") or []
                            if 8 <= len(re.sub(r"\D", "", b)) <= 14), None)
    label = _dname(((rec.get("labels") or [{}])[0]).get("name"))
    master = rec.get("master_id")
    return candidate(
        "music", rec.get("title"), "Discogs",
        subtitle=f"Édition de {pressed}" if pressed else None,
        creators=creators, year=rec.get("year") or year_of(rec.get("released")),
        publisher=None if label in ("Not On Label", "") else label, format=fmt or None, barcode=code,
        genre=", ".join(dict.fromkeys([*(rec.get("genres") or []), *(rec.get("styles") or [])][:4])),
        description="\n".join(lines) or None, runtime=round(total / 60) if total >= 60 else None,
        cover=rec.get("cover"), source_url=rec.get("uri"),
        external_id=f"discogs:master:{master}" if master else f"discogs:release:{rec.get('id')}",
    )


def _one_per_album(hits, limit, by_popularity=False):
    """One pressing per album (master). By barcode: most owned first, and the bootlegs that reuse a
    barcode (owned by a handful of people) dropped. By title: search relevance, CD pressings first."""
    if by_popularity:
        have = lambda h: (h.get("community") or {}).get("have") or 0
        hits = sorted(hits, key=have, reverse=True)
        hits = [h for h in hits if have(h) * 10 >= have(hits[0])] if hits else []
    else:
        hits = sorted(hits, key=lambda h: "CD" not in (h.get("format") or []))
    seen, out = set(), []
    for h in hits:
        album = h.get("master_id") or f"release:{h.get('id')}"
        if album not in seen:
            seen.add(album)
            out.append({k: h.get(k) for k in DISCOGS_HIT_FIELDS})
    return out[:limit]


def _filled(base, details):
    return {**base, **{k: v for k, v in (details or {}).items() if v not in (None, "", [])}}


async def discogs(client, query=None, barcode=None, limit=6, trace=None):
    """Discogs by barcode (the exact pressing, cached) or by title (the album), with artists, tracklist,
    cover and the album's original year."""
    if barcode:
        cache_key = f"discogs:barcode:{barcode}"
        hits = db.cache_get(cache_key)
        cached = hits is not None
        if hits is None:
            found = await discogs_get(client, "/database/search", barcode=barcode, type="release", per_page=50)
            if found is None:
                if trace is not None:
                    trace["discogs"] = "erreur"
                return []
            hits = _one_per_album(found.get("results") or [], 3, by_popularity=True)
            db.cache_set(cache_key, hits, days=180 if hits else 7)
        if trace is not None:
            trace["discogs"] = f"{len(hits)}{' (cache)' if cached else ''}"
        releases = await asyncio.gather(*(safe(discogs_record(client, "release", h["id"])) for h in hits))
        recs = [_filled(_from_search(h), r) for h, r in zip(hits, releases)]
        masters = await asyncio.gather(*(safe(discogs_record(client, "master", r["master_id"])) if r.get("master_id")
                                         else asyncio.sleep(0, None) for r in recs))
        out = []
        for rec, m in zip(recs, masters):
            original = (m or {}).get("year") or None
            pressed = rec.get("year") if original and (rec.get("year") or 0) > original else None
            out.append(discogs_candidate({**rec, "year": original or rec.get("year")}, barcode, pressed))
        return out
    found = await discogs_get(client, "/database/search", q=query, type="release", format="CD", per_page=25)
    if found is not None and not found.get("results"):  # not on CD: any format
        found = await discogs_get(client, "/database/search", q=query, type="release", per_page=25)
    hits = _one_per_album((found or {}).get("results") or [], limit)
    details = await asyncio.gather(*(safe(discogs_record(client, "master", h["master_id"])) if h.get("master_id")
                                     else safe(discogs_record(client, "release", h["id"])) for h in hits))
    # A master is the album as a whole: label and format come from the matching CD pressing.
    # The barcode of whichever pressing matched would not be the user's own copy's.
    return [discogs_candidate({**_filled(_from_search(h), d), "barcodes": []}) for h, d in zip(hits, details)]


def parse_discogs_id(text):
    """'249504', 'r249504', '[m13814]' or a discogs.com link -> ('release' | 'master', id). A bare number is a
    release, as on the release pages ("Release [r249504]")."""
    t = (text or "").strip().lower()
    m = re.search(r"\b(release|master)s?/(\d+)", t) or re.fullmatch(r"\[?([rm])?(\d+)\]?", t)
    if not m:
        return None
    return ("master" if (m.group(1) or "r")[0] == "m" else "release"), int(m.group(2))


async def discogs_by_id(client, kind, rid):
    """A release is one pressing: its label, format and barcode, the year of the album from its master.
    A master is the album: label and format from its main release, no barcode (not necessarily the user's copy)."""
    rec = await discogs_record(client, kind, rid)
    if not rec:
        return []
    if kind == "master":
        main = await safe(discogs_record(client, "release", rec["main_release"])) if rec.get("main_release") else None
        main = main or {}
        if not any(f.get("name") == "CD" for f in main.get("formats") or []):  # often the original vinyl
            main = {**main, "formats": []}
        return [discogs_candidate({**_filled(main, rec), "master_id": rid, "barcodes": []})]
    master = await safe(discogs_record(client, "master", rec["master_id"])) if rec.get("master_id") else None
    original = (master or {}).get("year") or None
    year = rec.get("year") or year_of(rec.get("released"))
    pressed = year if original and (year or 0) > original else None
    return [discogs_candidate({**rec, "year": original or year}, pressed=pressed)]


# ---------------------------------------------------------------- movies / games

TMDB_STATUS = {
    "Returning Series": "ongoing", "In Production": "production", "Post Production": "production",
    "Planned": "production", "Pilot": "production", "Rumored": "production",
    "Ended": "ended", "Canceled": "ended", "Released": "ended",
}


async def tmdb(client, query, limit=6, kinds=("movie", "tv")):
    k = key("TMDB_API_KEY")
    if not k:
        return []
    auth = {"headers": {"Authorization": f"Bearer {k}"}} if k.startswith("eyJ") else {"params": {"api_key": k}}
    base = "https://api.themoviedb.org/3"

    async def call(path, **params):
        kw = {"headers": auth.get("headers", {}), "params": {**auth.get("params", {}), **params}}
        r = await get(client, base + path, **kw)
        return r.json() if r else {}

    hits = [h for h in (await call("/search/multi", query=query, language="fr-FR")).get("results", [])
            if h.get("media_type") in kinds][:limit]
    details = await asyncio.gather(*(call(f"/{h['media_type']}/{h['id']}", language="fr-FR",
                                          append_to_response="credits") for h in hits))
    out = []
    for h, d in zip(hits, details):
        credits = d.get("credits") or {}
        directors = [c["name"] for c in credits.get("crew", []) if c.get("job") == "Director"] or \
                    [c["name"] for c in d.get("created_by", [])]
        title = h.get("title") or h.get("name")
        original = h.get("original_title") or h.get("original_name")
        runtime = d.get("runtime") or (d.get("episode_run_time") or [None])[0]
        out.append(candidate(
            "tv" if h["media_type"] == "tv" else "movie", title, "TMDB",
            subtitle=original if original and original != title else None,
            creators=", ".join(directors[:2]), year=year_of(h.get("release_date") or h.get("first_air_date")),
            description=h.get("overview"), runtime=runtime,
            genre=", ".join(g["name"] for g in d.get("genres", [])[:3]),
            cast_members=", ".join(c["name"] for c in credits.get("cast", [])[:6]),
            publisher=", ".join(c["name"] for c in d.get("production_companies", [])[:1]),
            work_status=TMDB_STATUS.get(d.get("status")),
            external_id=f"tmdb:{h['media_type']}:{h['id']}",
            cover=f"https://image.tmdb.org/t/p/w500{h['poster_path']}" if h.get("poster_path") else None,
            source_url=f"https://www.themoviedb.org/{h['media_type']}/{h['id']}",
        ))
    return out


async def rawg(client, query, limit=6):
    k = key("RAWG_API_KEY")
    if not k:
        return []
    r = await get(client, "https://api.rawg.io/api/games", params={"search": query, "page_size": limit, "key": k})
    out = []
    for g in (r.json().get("results", []) if r else []):
        out.append(candidate(
            "videogame", g.get("name"), "RAWG",
            year=year_of(g.get("released")), cover=g.get("background_image"),
            format=", ".join(p["platform"]["name"] for p in (g.get("platforms") or [])[:4]),
            genre=", ".join(x["name"] for x in g.get("genres", [])[:2]),
            source_url=f"https://rawg.io/games/{g.get('slug')}",
        ))
    return out


async def bgg(client, query, limit=6):
    k = key("BGG_TOKEN")
    if not k:
        return []
    hdr = {"Authorization": f"Bearer {k}"}
    r = await get(client, "https://boardgamegeek.com/xmlapi2/search",
                  params={"query": query, "type": "boardgame"}, headers=hdr)
    ids = [i.get("id") for i in ET.fromstring(r.content).findall("item")][:limit] if r else []
    if not ids:
        return []
    r = await get(client, "https://boardgamegeek.com/xmlapi2/thing", params={"id": ",".join(ids)}, headers=hdr)
    out = []
    for it in (ET.fromstring(r.content).findall("item") if r else []):
        def val(tag):
            e = it.find(tag)
            return e.get("value") if e is not None else None

        def links(kind):
            return [lk.get("value") for lk in it.findall(f"link[@type='{kind}']")]

        name = next((n.get("value") for n in it.findall("name") if n.get("type") == "primary"), None)
        lo, hi = val("minplayers"), val("maxplayers")
        out.append(candidate(
            "boardgame", name, "BoardGameGeek",
            creators=", ".join(links("boardgamedesigner")[:3]), publisher=(links("boardgamepublisher") or [None])[0],
            year=year_of(val("yearpublished")), players=(f"{lo}-{hi}" if lo != hi else lo) if lo else None,
            playtime=f"{val('playingtime')} min" if val("playingtime") not in (None, "0") else None,
            genre=", ".join(links("boardgamecategory")[:2]),
            description=strip_html(html.unescape(it.findtext("description") or "")),
            cover=it.findtext("image"), source_url=f"https://boardgamegeek.com/boardgame/{it.get('id')}",
        ))
    return out


async def tmdb_tv(client, query, limit=6):
    return await tmdb(client, query, limit, kinds=("tv",))


TITLE_SEARCH = {"movie": tmdb, "tv": tmdb_tv, "videogame": rawg, "boardgame": bgg}
MISSING_KEY = {"movie": "TMDB_API_KEY", "tv": "TMDB_API_KEY", "videogame": "RAWG_API_KEY", "boardgame": "BGG_TOKEN"}
DISC_TYPES = ("movie", "tv")

# ---------------------------------------------------------------- series & volumes

parse_series = db.parse_series


def with_series(c):
    """Fill series/volume for books whose title carries a volume number."""
    if c.get("series") or c.get("media_type") != "book":
        return c
    parsed = parse_series(c.get("title"))
    if parsed:
        series, vol, rest, extra = parsed
        c.update(series=series, volume=vol, title=rest or f"{series} – Tome {vol}")
        if extra and not c.get("subtitle"):
            c["subtitle"] = extra
    return c


def parse_season(title):
    """'Breaking Bad: Season 1' -> ('Breaking Bad', 1)."""
    m = re.match(r"^(.+?)[\s:,\-–]+(?:the\s+)?(?:complete\s+|l'int[ée]grale\s+de\s+la\s+)?(?:season|saison|series)\s*(\d+)\b",
                 title or "", re.I)
    return (m[1].strip(), int(m[2])) if m else (title, None)


ANILIST_STATUS = {"RELEASING": "ongoing", "HIATUS": "ongoing", "NOT_YET_RELEASED": "production",
                  "FINISHED": "ended", "CANCELLED": "ended"}


async def series_status(name, media_type):
    """Publication status of a series, when a free source knows it exactly (AniList for manga, TMDB for TV)."""
    target = db.norm(name)
    async with _client() as client:
        if media_type == "book":
            query = "query($s:String){Page(perPage:8){media(search:$s,type:MANGA){status title{romaji english native} synonyms}}}"
            try:
                r = await client.post("https://graphql.anilist.co", json={"query": query, "variables": {"s": name}})
                media = r.json()["data"]["Page"]["media"] if r.status_code == 200 else []
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                return None
            for m in media:
                if any(db.norm(n) == target for n in [*(m.get("title") or {}).values(), *(m.get("synonyms") or [])] if n):
                    return ANILIST_STATUS.get(m.get("status"))
        if media_type in DISC_TYPES:
            for hit in await safe(tmdb(client, name, 3, kinds=("tv",))):
                if target in (db.norm(hit["title"]), db.norm(hit.get("subtitle"))):
                    return hit.get("work_status")
    return None


# ---------------------------------------------------------------- generic UPC/EAN

PLATFORMS = ["PS5", "PS4", "PS3", "PS2", "PlayStation 5", "PlayStation 4", "Xbox Series X", "Xbox One",
             "Xbox 360", "Nintendo Switch 2", "Nintendo Switch", "Switch", "Wii U", "Wii", "3DS", "DS", "PC"]
MOVIE_FORMATS = [(r"\b(4k|uhd|ultra[\s-]*hd)\b", "Blu-ray 4K"), (r"blu-?ray", "Blu-ray"), (r"\bdvd\b", "DVD")]
STEELBOOK = re.compile(r"steel\s*-?\s*book", re.I)
FORMAT_WORDS = (r"4k(?:\s*ultra\s*hd)?|ultra[\s-]*hd|uhd|blu-?ray(?:\s*3d)?|dvd|steel\s*-?\s*book|digital(?:\s*copy|\s*hd)?"
                r"|combo(?:\s*pack)?|widescreen|full\s*screen|[ée]dition\s+(?:collector|limit[ée]e|sp[ée]ciale)"
                r"|(?:collector'?s|limited|special)\s+edition|region\s*free|import|vost(?:fr)?|ps\d|xbox|switch|cd|vinyl")


def classify(title, category):
    """Guess (media type, format, steelbook) from a retail product title/category. steelbook: 1 or None (unknown)."""
    low = f"{title} {category}".lower()
    steel = 1 if STEELBOOK.search(low) else None
    for p in PLATFORMS:
        if re.search(rf"\b{re.escape(p.lower())}\b", low) and ("game" in low or "jeu" in low or "video" in low
                                                              or p not in ("PC", "DS", "Switch")):
            return "videogame", p, None
    if "video game" in low or "jeux vidéo" in low:
        return "videogame", None, None
    disc = "tv" if parse_season(title)[1] or re.search(r"\b(?:saison|season|mini-?s[ée]rie|tv series)\b", low) else "movie"
    for pat, fmt in MOVIE_FORMATS:
        if re.search(pat, low):
            return disc, fmt, steel
    if steel or "movies" in low or "films" in low:
        return disc, None, steel
    if "board game" in low or "jeux de société" in low or "card game" in low:
        return "boardgame", None, None
    if "vinyl" in low or "vinyle" in low:
        return "music", "Vinyle", None
    if "music" in low or "musique" in low or re.search(r"\bcd\b", low):
        return "music", "CD", None
    if "book" in low or "livre" in low:
        return "book", None, None
    return None, None, None


def clean_title(title):
    """'Inception (Blu-ray + DVD) [Steelbook]' -> 'Inception'; 'Zelda - Nintendo Switch' -> 'Zelda'."""
    t = re.sub(rf"[\(\[][^\)\]]*(?:{FORMAT_WORDS}|edition)[^\)\]]*[\)\]]", " ", title or "", flags=re.I)
    t = re.sub(rf"\s+[-–]\s+({'|'.join(map(re.escape, PLATFORMS))})\s*$", "", t, flags=re.I)
    t = re.sub(rf"(?<![\w'])(?:{FORMAT_WORDS})(?![\w'])", " ", t, flags=re.I)
    t = re.sub(r"\s*[+/&]\s*(?=[+/&\s]*$)", " ", t)      # dangling "+" / "/" left by removed formats
    t = re.sub(r"(\s[+/&])+\s*$|^\s*[+/&]", " ", t)
    return re.sub(r"\s{2,}", " ", t).strip(" -–:+/,")


async def upcitemdb(client, code, warnings, trace):
    """UPCitemdb free tier: 100 requests/day, so every answer is cached locally."""
    cache_key = f"upcitemdb:{code}"
    data = db.cache_get(cache_key)
    cached = data is not None
    if data is None:
        try:
            r = await client.get("https://api.upcitemdb.com/prod/trial/lookup", params={"upc": code})
        except httpx.HTTPError:
            warnings.append("upc_error")
            trace["upcitemdb"] = "erreur réseau"
            return []
        if r.status_code == 429:
            warnings.append("upc_limit")
            trace["upcitemdb"] = "limite du jour atteinte"
            return []
        if r.status_code not in (200, 400, 404):
            warnings.append("upc_error")
            trace["upcitemdb"] = f"HTTP {r.status_code}"
            return []
        data = r.json() if r.status_code == 200 else {"items": []}
        db.cache_set(cache_key, {"items": data.get("items", [])}, days=180 if data.get("items") else 7)
    trace["upcitemdb"] = f"{len(data.get('items', []))}{' (cache)' if cached else ''}"
    out = []
    for it in data.get("items", []):
        mtype, fmt, steel = classify(it.get("title", ""), it.get("category", ""))
        images = [i for i in it.get("images", []) if i.startswith("http")]
        out.append(candidate(
            mtype or "other", clean_title(it.get("title", "")), "UPCitemdb",
            publisher=it.get("brand"), description=strip_html(it.get("description")),
            barcode=code, format=fmt, steelbook=steel,
            cover=images[0].replace("http://", "https://", 1) if images else None,
        ))
    return out


SCANDEX = "https://scandex.gamery.app/api/v2/lookup"
SCANDEX_PLATFORMS = {"PC (Microsoft Windows)": "PC"}


async def scandex_get(client, code, token):
    """The documentation shows the bare token in the Authorization header; "Bearer <token>" is tried as well."""
    r = None
    for auth in (token, f"Bearer {token}"):
        r = await client.get(SCANDEX, params={"value": code}, headers={"Authorization": auth})
        if r.status_code != 401:
            break
    return r


async def scandex(client, code, trace):
    """ScanDex: video game barcodes (EAN / UPC) matched to the game and its platform (IGDB names). Token required.
    Only the title and the platform are kept (its terms forbid using the IGDB ids to look further);
    the title search on RAWG then adds cover, year and genres."""
    token = key("SCANDEX_TOKEN")
    if not token:
        trace["scandex"] = "pas de clé"
        return []
    cache_key = f"scandex:{code}"
    data = db.cache_get(cache_key)
    cached = data is not None
    if data is None:
        try:
            r = await scandex_get(client, code, token)
        except httpx.HTTPError:
            trace["scandex"] = "erreur réseau"
            return []
        if r.status_code not in (200, 404):  # 404: barcode unknown to ScanDex
            trace["scandex"] = f"HTTP {r.status_code}"
            return []
        try:
            raw = r.json() if r.status_code == 200 else {}
        except ValueError:
            trace["scandex"] = "réponse illisible"
            return []
        meta = raw.get("igdb_metadata") or {}  # null while the barcode is not matched to a game yet
        platform = meta.get("platform")
        data = {"name": meta.get("name") or raw.get("title"),
                "platform": platform.get("name") if isinstance(platform, dict) else raw.get("platform")}
        data = data if data["name"] else {}
        db.cache_set(cache_key, data, days=180 if data else 7)
    trace["scandex"] = f"{1 if data else 0}{' (cache)' if cached else ''}"
    if not data:
        return []
    return [candidate("videogame", data["name"], "ScanDex", barcode=code,
                      format=SCANDEX_PLATFORMS.get(data["platform"], data["platform"]))]


MYBLURAY_FORMATS = {"4K Ultra HD": "Blu-ray 4K"}


def _int(value):
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


async def mybluray(client, code, trace):
    """MyBluray public API (DVDFr data: French DVD / Blu-ray / 4K editions). Free, no key, non-commercial use."""
    cache_key = f"mybluray:{code}"
    data = db.cache_get(cache_key)
    cached = data is not None
    if data is None:
        try:
            r = await client.get(f"https://mybluray.fr/api/product/{code}", headers={"Accept": "application/json"})
        except httpx.HTTPError:
            trace["mybluray"] = "erreur réseau"
            return []
        if r.status_code not in (200, 404):
            trace["mybluray"] = f"HTTP {r.status_code}"
            return []
        try:
            data = r.json() if r.status_code == 200 else {}
        except ValueError:
            trace["mybluray"] = "réponse illisible"
            return []
        returned = _int(data.get("isbn"))
        if not returned or returned != _int(code):  # unknown codes get an unrelated record (isbn 0): ignore it
            data = {}
        db.cache_set(cache_key, data, days=180 if data else 7)
    trace["mybluray"] = f"{1 if data.get('title') else 0}{' (cache)' if cached else ''}"
    if not data.get("title"):
        return []
    is_series = str(data.get("categorie", "")).lower().startswith("série")
    title = re.sub(r"\s*\((?:Série|Mini-série)\)\s*$", "", data["title"]).strip()
    original = (data.get("title_vo") or "").strip()
    edition = " ".join(str(data.get(k) or "") for k in ("edition", "collection")).strip()
    runtime = re.match(r"\d+", str(data.get("duree") or ""))
    media = data.get("media") or None
    return [candidate(
        "tv" if is_series else "movie", title, "MyBluray (DVDFr)",
        subtitle=" · ".join(x for x in (original if original and db.norm(original) != db.norm(title) else "", edition) if x),
        year=year_of(data.get("annee")), description=(data.get("description") or "").strip() or None,
        cover=data.get("image"), publisher=data.get("editeur"), format=MYBLURAY_FORMATS.get(media, media),
        steelbook=1 if STEELBOOK.search(f"{data['title']} {edition}") else None,
        cast_members=", ".join((data.get("acteurs") or [])[:6]),
        runtime=int(runtime.group()) if runtime and not is_series else None,
        genre=", ".join((data.get("genres") or [])[:2]), barcode=code, source_url=data.get("source"),
        _query=original or title, _year=year_of(data.get("annee")),
    )]


async def openproductsfacts(client, code):
    r = await get(client, f"https://world.openproductsfacts.org/api/v2/product/{code}.json")
    p = (r.json() if r else {}).get("product")
    if not p or not p.get("product_name"):
        return []
    mtype, fmt, steel = classify(p["product_name"], p.get("categories", ""))
    return [candidate(mtype or "other", clean_title(p["product_name"]), "Open Products Facts",
                      publisher=p.get("brands"), barcode=code, format=fmt, steelbook=steel,
                      cover=p.get("image_front_url") or p.get("image_url"))]


async def enrich(client, c, limit=4, trace=None):
    """Turn a retail hit (product title + photo) into proper candidates from the type's database.
    The raw retail hit is kept last so the user can still pick it (or type the record by hand)."""
    finder = {**TITLE_SEARCH, "music": itunes_albums}.get(c["media_type"])
    query = c.get("_query") or c["title"]
    query, season = parse_season(query) if c["media_type"] in DISC_TYPES else (query, None)
    if c["media_type"] in DISC_TYPES:
        kinds = ("tv",) if c["media_type"] == "tv" else ("movie", "tv")
        hits = await safe(tmdb(client, query, limit, kinds=kinds)) if key("TMDB_API_KEY") else []
        if c.get("_year"):
            hits.sort(key=lambda h: abs((h.get("year") or 0) - c["_year"]))
            # Same title, other era (remakes, homonyms): drop when a hit from the disc's own years exists.
            close = [h for h in hits if abs((h.get("year") or 0) - c["_year"]) <= 2]
            hits = close or hits[:1]
        if trace is not None:
            trace["tmdb"] = f"« {query} » -> {len(hits)}" if key("TMDB_API_KEY") else "pas de clé"
    else:
        hits = await safe(finder(client, query, limit)) if finder else []
    out = []
    for h in hits:
        rich = dict(h)
        for k in ("barcode", "format", "steelbook"):
            if c.get(k) is not None:
                rich[k] = c[k]
        if c.get("source", "").startswith("MyBluray") and c.get("cover"):
            rich["cover"] = c["cover"]  # the scanned edition's own sleeve
        if len(c.get("cast_members") or "") > len(rich.get("cast_members") or ""):
            rich["cast_members"] = c["cast_members"]  # keep the fuller cast list
        if season and rich.get("external_id", "").startswith("tmdb:tv:"):
            rich.update(series=rich["title"], volume=season, title=f"{rich['title']} – Saison {season}")
        merged = merge([rich, c])
        if db.norm(merged.get("subtitle")) == db.norm(merged["title"]):
            merged.pop("subtitle")
        out.append(merged)
    return [*out, c]


# ---------------------------------------------------------------- public API

def _client():
    return httpx.AsyncClient(headers=HEADERS, timeout=TIMEOUT, follow_redirects=True)


async def lookup_barcode(code, hint=None):
    """Return (candidates, warnings). Warnings: upc_limit, upc_error, tmdb_missing, scandex_missing."""
    code = re.sub(r"[^0-9Xx]", "", code or "")
    warnings = []
    if not code:
        return [], warnings
    async with _client() as client:
        isbn = isbn13(code)
        if isbn:
            found = [with_series(c) for c in await books_by_isbn(client, isbn)]
            log.info("code-barres %s (ISBN %s) -> %d proposition(s) : %s", code, isbn, len(found),
                     ", ".join(c["source"] for c in found) or "aucune source")
            return found, warnings
        trace = {}
        # Every source is asked whatever the chosen type: that type is remembered on the add screen, so a
        # film scanned while "board game" is still selected must be found anyway. The type only orders results.
        mbr, game, dc, opf, mb = await asyncio.gather(
            safe(mybluray(client, code, trace)),
            safe(scandex(client, code, trace)),
            safe(discogs(client, barcode=code, trace=trace)),
            safe(openproductsfacts(client, code)),
            safe(musicbrainz(client, f"barcode:{code}", 3)))
        trace["openproductsfacts"] = len(opf)
        trace["musicbrainz"] = len(mb)
        music = dc or mb  # MusicBrainz only when Discogs doesn't know the CD
        # UPCitemdb only has 100 free lookups a day: skip it when MyBluray, ScanDex or a music database knows the code.
        retail = mbr or game or ([] if music else await safe(upcitemdb(client, code, warnings, trace))) or opf
        for c in retail:
            if c["media_type"] == "other" and hint:
                c["media_type"] = hint
        if (hint in DISC_TYPES or any(c["media_type"] in DISC_TYPES for c in retail)) and not key("TMDB_API_KEY"):
            warnings.append("tmdb_missing")
        if hint == "videogame" and not key("SCANDEX_TOKEN"):
            warnings.append("scandex_missing")
        groups = await asyncio.gather(*(enrich(client, c, trace=trace) for c in retail))
        found = [*music, *(c for g in groups for c in g)]
        if hint:
            found.sort(key=lambda c: c["media_type"] != hint)
        found = [{k: v for k, v in c.items() if not k.startswith("_")} for c in found]
        log.info("code-barres %s (type %s) : %s -> %d proposition(s)%s", code, hint or "auto",
                 ", ".join(f"{k}={v}" for k, v in trace.items()), len(found),
                 f" ; alertes : {', '.join(warnings)}" if warnings else "")
        return found, warnings


async def search(query, media_type):
    query = (query or "").strip()
    if not query:
        return [], None
    async with _client() as client:
        if media_type == "book":
            g, ol = await asyncio.gather(safe(google_books(client, query)), safe(openlibrary_search(client, query)))
            return [with_series(c) for c in (g + ol)[:12]], None
        if media_type == "music":
            found = await safe(discogs(client, query=query))
            if not found:  # Discogs unreachable or unaware: iTunes and MusicBrainz
                it, mb = await asyncio.gather(safe(itunes_albums(client, query)), safe(musicbrainz(client, query)))
                found = (it + mb)[:12]
            return found, None
        if media_type in TITLE_SEARCH:
            if not key(MISSING_KEY[media_type]):
                return [], MISSING_KEY[media_type]
            return await safe(TITLE_SEARCH[media_type](client, query)), None
        return [], None


async def discogs_lookup(ref):
    """A CD by its Discogs release or master ID (or link). Returns None when the reference is not one."""
    parsed = parse_discogs_id(ref)
    if not parsed:
        return None
    async with _client() as client:
        found = await safe(discogs_by_id(client, *parsed))
    log.info("discogs %s %s -> %d proposition(s)", *parsed, len(found))
    return found


async def download_image(url, max_bytes=10_000_000):
    """Fetch an image; return (bytes, extension) or (None, http_status)."""
    try:
        async with _client() as client:
            r = await client.get(url)
    except httpx.HTTPError:
        return None, 0
    ctype = r.headers.get("content-type", "").split(";")[0]
    if r.status_code != 200 or not ctype.startswith("image/") or len(r.content) > max_bytes:
        return None, r.status_code
    if len(r.content) < 200:  # 1x1 "no cover" placeholders
        return None, 404
    ext = {"image/png": "png", "image/webp": "webp", "image/gif": "gif"}.get(ctype, "jpg")
    return r.content, ext
