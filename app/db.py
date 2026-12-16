"""SQLite storage.

profiles ─< collections ─< items >─ works (a series, or a standalone work; shared by every profile)
items ─< item_reads >─ profiles (seen / read, per profile)
"""
import json
import os
import re
import secrets
import sqlite3
import unicodedata
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

DATA_DIR = Path(os.environ.get("BILLYBRARY_DATA", Path(__file__).resolve().parent.parent / "data"))
COVERS_DIR = DATA_DIR / "covers"

MEDIA_TYPES = ("book", "boardgame", "movie", "tv", "music", "videogame", "other")
STATUSES = ("owned", "wishlist", "lent", "ordered")
WORK_STATUSES = ("ongoing", "production", "ended")

# Every editable item column (besides id / collection / work / timestamps).
ITEM_FIELDS = (
    "media_type", "title", "subtitle", "creators", "publisher", "year", "barcode",
    "description", "cover", "format", "pages", "runtime", "players", "playtime",
    "genre", "language", "rating", "status", "loaned_to", "location", "price",
    "notes", "source_url", "volume", "steelbook", "cast_members", "external_id",
)
INT_FIELDS = {"year", "pages", "runtime", "rating"}
FLOAT_FIELDS = {"price", "volume"}

TABLES = """
CREATE TABLE IF NOT EXISTS profiles(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6b5bff',
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  lock_level INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  library_token TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS collections(
  id INTEGER PRIMARY KEY,
  profile_id INTEGER REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  media_type TEXT NOT NULL DEFAULT 'mixed',
  color TEXT NOT NULL DEFAULT '#6b5bff',
  share_token TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS works(
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,                   -- 'series' | 'work'
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  status TEXT,                          -- ongoing | production | ended | NULL (inconnu)
  status_auto INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL DEFAULT 0,   -- automatic status lookup already attempted
  UNIQUE(kind, key)
);
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY,
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  work_id INTEGER REFERENCES works(id) ON DELETE SET NULL,
  media_type TEXT NOT NULL DEFAULT 'book',
  title TEXT NOT NULL,
  subtitle TEXT, creators TEXT, publisher TEXT, year INTEGER, barcode TEXT,
  description TEXT, cover TEXT, format TEXT, pages INTEGER, runtime INTEGER,
  players TEXT, playtime TEXT, genre TEXT, language TEXT,
  rating INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'owned',
  loaned_to TEXT, location TEXT, price REAL, notes TEXT, source_url TEXT,
  volume REAL, steelbook INTEGER, cast_members TEXT, external_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS item_tags(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY(item_id, tag)
);
CREATE TABLE IF NOT EXISTS item_reads(
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(item_id, profile_id)
);
CREATE TABLE IF NOT EXISTS lookup_cache(key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
"""

# Columns added after the first release: (table, column, declaration).
MIGRATIONS = [
    ("collections", "profile_id", "INTEGER REFERENCES profiles(id) ON DELETE CASCADE"),
    ("items", "work_id", "INTEGER REFERENCES works(id) ON DELETE SET NULL"),
    ("items", "volume", "REAL"),
    ("items", "steelbook", "INTEGER"),
    ("items", "cast_members", "TEXT"),
    ("items", "external_id", "TEXT"),
]

INDEXES = """
CREATE INDEX IF NOT EXISTS items_collection ON items(collection_id);
CREATE INDEX IF NOT EXISTS items_barcode ON items(barcode);
CREATE INDEX IF NOT EXISTS items_work ON items(work_id);
CREATE INDEX IF NOT EXISTS collections_profile ON collections(profile_id);
"""


def norm(text):
    """Accent-free, lowercase, punctuation-free key: "L'Attaque des Titans!" -> "l attaque des titans"."""
    text = unicodedata.normalize("NFKD", str(text or ""))
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    return " ".join(re.sub(r"[^\w]+", " ", text).split())


SERIES_PATTERNS = [
    # "Dune - tome 1", "Harry Potter, T4 : La coupe de feu", "Naruto Vol. 3", "Astérix n°12"
    re.compile(r"^(?P<series>.{2,}?)[\s,:\-–(]+(?:tome|t\.?|vol\.?|volume|livre|book|n°|no\.|#)\s*"
               r"(?P<vol>\d+(?:[.,]\d+)?)\)?\s*(?:[:\-–,.]\s*(?P<rest>.+)|(?P<tail>.*))$", re.I),
    # BnF: "One piece. 1, À l'aube d'une grande aventure" / "Dorohedoro. 1 (Chaos éd.)"
    re.compile(r"^(?P<series>.{2,}?)\.\s+(?P<vol>\d+(?:[.,]\d+)?)\b\s*(?:,\s*(?P<rest>.+)|(?P<tail>.*))$"),
]


def parse_series(title):
    """Return (series, volume, volume_title, extra) when a title looks like a numbered volume."""
    for pattern in SERIES_PATTERNS:
        m = pattern.match((title or "").strip())
        if m:
            vol = float(m["vol"].replace(",", "."))
            series = m["series"].strip(" ,:-–")
            return series[:1].upper() + series[1:], int(vol) if vol.is_integer() else vol, \
                (m["rest"] or "").strip() or None, (m["tail"] or "").strip(" ,:-–") or None
    return None


@contextmanager
def connect():
    conn = sqlite3.connect(DATA_DIR / "billybrary.db", timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init():
    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    with connect() as c:
        c.execute("PRAGMA journal_mode = WAL")
        c.executescript(TABLES)
        for table, column, decl in MIGRATIONS:
            if column not in {r["name"] for r in c.execute(f"PRAGMA table_info({table})")}:
                c.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")
        c.executescript(INDEXES)
        if not get_setting(c, "secret"):
            set_setting(c, "secret", secrets.token_urlsafe(32))
        # Items from before series existed: detect "Title. 3" / "Title - tome 3" on books, then attach works.
        for row in c.execute("SELECT id, media_type, title, volume FROM items WHERE work_id IS NULL").fetchall():
            parsed = parse_series(row["title"]) if row["media_type"] == "book" and row["volume"] is None else None
            if parsed:
                c.execute("UPDATE items SET volume = ? WHERE id = ?", (parsed[1], row["id"]))
            assign_work(c, row["id"], parsed[0] if parsed else KEEP)
        if not get_setting(c, "migrated:tv"):
            move_tv_items(c)
            set_setting(c, "migrated:tv", "1")


def move_tv_items(c):
    """TV series used to be filed under films: move them, once, to their own type.
    A series is recognised by its TMDB id, or by the MyBluray answer cached when its disc was scanned."""
    for row in c.execute("SELECT id, barcode, external_id, work_id FROM items WHERE media_type = 'movie'").fetchall():
        tv = (row["external_id"] or "").startswith("tmdb:tv:")
        if not tv and row["barcode"]:
            cached = c.execute("SELECT value FROM lookup_cache WHERE key = ?", (f"mybluray:{row['barcode']}",)).fetchone()
            tv = bool(cached) and str(json.loads(cached["value"]).get("categorie", "")).lower().startswith("série")
        if not tv:
            continue
        c.execute("UPDATE items SET media_type = 'tv' WHERE id = ?", (row["id"],))
        wid = assign_work(c, row["id"])
        c.execute("UPDATE works SET media_type = 'tv' WHERE id = ?", (wid,))
        old = c.execute("SELECT status, status_auto FROM works WHERE id = ?", (row["work_id"],)).fetchone()
        if wid != row["work_id"] and old and old["status"]:  # keep the shared status
            c.execute("UPDATE works SET status = ?, status_auto = ?, checked = 1 WHERE id = ? AND status IS NULL",
                      (old["status"], old["status_auto"], wid))
    prune_works(c)


def get_setting(c, key):
    row = c.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def set_setting(c, key, value):
    c.execute("INSERT INTO settings(key, value) VALUES (?, ?) "
              "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, value))


# ---------------------------------------------------------------- cleaning

def clean_item(data):
    """Keep known fields, coerce types, normalise blanks to NULL."""
    out = {}
    for key in ITEM_FIELDS:
        if key not in data:
            continue
        val = data[key]
        if isinstance(val, str):
            val = val.strip() or None
        if key == "steelbook":
            val = {True: 1, False: 0, 1: 1, 0: 0, "1": 1, "0": 0, "yes": 1, "no": 0, "oui": 1, "non": 0}.get(val)
        elif val is not None and key in INT_FIELDS:
            try:
                val = int(float(val))
            except (TypeError, ValueError):
                val = None
        elif val is not None and key in FLOAT_FIELDS:
            try:
                val = float(str(val).replace(",", "."))
            except ValueError:
                val = None
        out[key] = val
    if out.get("media_type") not in (None, *MEDIA_TYPES):
        out["media_type"] = "other"
    if out.get("status") not in (None, *STATUSES):
        out["status"] = "owned"
    if "rating" in out:
        out["rating"] = max(0, min(5, out["rating"] or 0))
    return out


def clean_tags(tags):
    seen = []
    for t in tags or []:
        t = " ".join(str(t).split()).strip("# ").lower()
        if t and t not in seen:
            seen.append(t[:40])
    return seen


def clean_work_status(value):
    return value if value in WORK_STATUSES else None


# ---------------------------------------------------------------- works (series & standalone works)

KEEP = object()


def ensure_work(c, kind, key, name, media_type):
    row = c.execute("SELECT id FROM works WHERE kind = ? AND key = ?", (kind, key)).fetchone()
    if row:
        return row["id"]
    return c.execute("INSERT INTO works(kind, key, name, media_type) VALUES (?, ?, ?, ?)",
                     (kind, key, name, media_type)).lastrowid


def assign_work(c, item_id, series=KEEP):
    """Attach an item to its series (if any) or to its standalone work. Returns the work id."""
    it = c.execute("""SELECT i.media_type, i.title, i.external_id, w.kind, w.name AS wname
                      FROM items i LEFT JOIN works w ON w.id = i.work_id WHERE i.id = ?""", (item_id,)).fetchone()
    if series is KEEP:
        series = it["wname"] if it["kind"] == "series" else None
    series = " ".join(str(series or "").split())
    mt = it["media_type"]
    if series and norm(series):
        wid = ensure_work(c, "series", f"{mt}:{norm(series)}", series, mt)
    else:
        key = it["external_id"] or f"{mt}:{norm(it['title'])}"
        wid = ensure_work(c, "work", key, it["title"], mt)
    c.execute("UPDATE items SET work_id = ? WHERE id = ?", (wid, item_id))
    return wid


def set_work_status(c, work_id, status, auto=False):
    c.execute("UPDATE works SET status = ?, status_auto = ?, checked = 1 WHERE id = ?",
              (clean_work_status(status), int(auto), work_id))


def prune_works(c):
    c.execute("DELETE FROM works WHERE id NOT IN (SELECT work_id FROM items WHERE work_id IS NOT NULL)")


# ---------------------------------------------------------------- reads

ITEM_SELECT = """
SELECT i.*, w.kind AS work_kind, w.name AS work_name, w.status AS work_status, w.status_auto AS work_status_auto,
       EXISTS(SELECT 1 FROM item_reads r WHERE r.item_id = i.id AND r.profile_id = :pid) AS read
FROM items i
JOIN collections col ON col.id = i.collection_id
LEFT JOIN works w ON w.id = i.work_id
"""


def fetch_items(c, pid, where="", params=None):
    """Items visible to profile `pid` (its own library), with series, work status and read flag."""
    params = {"pid": pid, **(params or {})}
    rows = c.execute(f"{ITEM_SELECT} WHERE col.profile_id = :pid {where} ORDER BY i.created_at DESC, i.id DESC",
                     params).fetchall()
    ids = [r["id"] for r in rows]
    tags = {}
    if ids:
        for r in c.execute(f"SELECT item_id, tag FROM item_tags WHERE item_id IN ({','.join('?' * len(ids))}) "
                           "ORDER BY tag", ids):
            tags.setdefault(r["item_id"], []).append(r["tag"])
    out = []
    for r in rows:
        d = dict(r)
        d["series"] = d.pop("work_name") if d.pop("work_kind") == "series" else None
        d.pop("work_name", None)
        d["read"] = bool(d["read"])
        d["work_status_auto"] = bool(d["work_status_auto"])
        if d["volume"] is not None and float(d["volume"]).is_integer():
            d["volume"] = int(d["volume"])
        d["tags"] = tags.get(r["id"], [])
        out.append(d)
    return out


def bare_barcode(code):
    """Barcode without leading zeros: a UPC-A and the same code read as an EAN-13 compare equal."""
    return re.sub(r"[^0-9X]", "", str(code or "").upper()).lstrip("0")


def find_duplicates(c, pid, data, series=None):
    """Items of the profile's library that look like `data` (an item about to be added): the same barcode, or the
    same type and the same title or source record (TMDB, Discogs…), unless the series, volume, source record or
    creator tell them apart ("Tome 1" of two series, two films called "Dune", two albums called "Greatest Hits")."""
    code = bare_barcode(data.get("barcode"))
    title, ext, vol = norm(data.get("title")), data.get("external_id"), data.get("volume")
    series, creator = norm(series), norm((data.get("creators") or "").split(",")[0])
    found = []
    for it in fetch_items(c, pid):
        if code and bare_barcode(it["barcode"]) == code:
            found.append(it)
            continue
        if it["media_type"] != (data.get("media_type") or "book"):
            continue
        same_volume = vol is not None and it["volume"] is not None and float(it["volume"]) == float(vol)
        same = (title and norm(it["title"]) == title) or (ext and it["external_id"] == ext) \
            or (series and same_volume and norm(it["series"]) == series)
        differ = (vol is not None and it["volume"] is not None and not same_volume) \
            or (series and it["series"] and norm(it["series"]) != series) \
            or (ext and it["external_id"] and it["external_id"] != ext) \
            or (creator and it["creators"] and norm(it["creators"].split(",")[0]) != creator)
        if same and not differ:
            found.append(it)
    return found


def fetch_collections(c, pid, where="", params=None):
    params = {"pid": pid, **(params or {})}
    rows = c.execute(f"""
        SELECT col.*, COUNT(i.id) AS item_count
        FROM collections col LEFT JOIN items i ON i.collection_id = col.id
        WHERE col.profile_id = :pid {where} GROUP BY col.id ORDER BY col.name COLLATE NOCASE""", params).fetchall()
    return [dict(r) for r in rows]


# ---------------------------------------------------------------- lookup cache

def cache_get(key):
    with connect() as c:
        row = c.execute("SELECT value FROM lookup_cache WHERE key = ? AND expires_at > ?",
                        (key, datetime.now(timezone.utc).isoformat())).fetchone()
    return json.loads(row["value"]) if row else None


def cache_set(key, value, days):
    expires = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
    with connect() as c:
        c.execute("INSERT INTO lookup_cache(key, value, expires_at) VALUES (?, ?, ?) "
                  "ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at",
                  (key, json.dumps(value), expires))
