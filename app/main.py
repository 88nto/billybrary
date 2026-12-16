"""Billybrary — self-hosted catalog for books, board games, movies, music and video games."""
import asyncio
import csv
import logging
import hashlib
import hmac
import io
import re
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import db, lookup

logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s - %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # one summary line per lookup is enough

STATIC = Path(__file__).resolve().parent.parent / "static"
COOKIE = "billybrary_session"
PRIVATE_FIELDS = ("notes", "loaned_to", "location", "price", "read", "work_status_auto")
PROFILE_COLORS = ("#6b5bff", "#2a78d6", "#1baf7a", "#eda100", "#eb6834", "#e34948", "#e87ba4", "#52514e")
MAX_ATTEMPTS = 5          # wrong PINs before the profile locks
LOCK_MINUTES = 5          # first lock; doubles on each consecutive lock, capped at 24 h


@asynccontextmanager
async def lifespan(_app):
    db.init()
    with db.connect() as c:
        pending = [r["id"] for r in c.execute("SELECT id FROM works WHERE kind = 'series' AND status IS NULL AND checked = 0")]
    task = asyncio.create_task(fill_pending_statuses(pending))
    yield
    task.cancel()


async def fill_pending_statuses(work_ids):
    for wid in work_ids:
        try:
            await autofill_series_status(wid)
        except Exception:  # network trouble: retried at next start
            pass


app = FastAPI(title="Billybrary", lifespan=lifespan, docs_url=None, redoc_url=None)


def now():
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- profiles & PIN sessions

def hash_pin(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), 200_000).hex()


def session_cookie(profile):
    with db.connect() as c:
        secret = db.get_setting(c, "secret")
    # The PIN hash is part of the signature: changing the PIN logs out every other device.
    sig = hmac.new(secret.encode(), f"profile:{profile['id']}:{profile['pin_hash']}".encode(), hashlib.sha256).hexdigest()
    return f"{profile['id']}.{sig}"


def current_profile(request):
    pid, _, sig = request.cookies.get(COOKIE, "").partition(".")
    if not pid.isdigit():
        return None
    with db.connect() as c:
        row = c.execute("SELECT * FROM profiles WHERE id = ?", (int(pid),)).fetchone()
    if not row:
        return None
    return dict(row) if hmac.compare_digest(session_cookie(row), f"{pid}.{sig}") else None


def logged_in_response(profile, payload, status=200):
    resp = JSONResponse(payload, status_code=status)
    resp.set_cookie(COOKIE, session_cookie(profile), max_age=3600 * 24 * 180, httponly=True, samesite="lax")
    return resp


def public_profile(p):
    return {"id": p["id"], "name": p["name"], "color": p["color"], "library_token": p["library_token"]}


def lock_remaining(p):
    if not p["locked_until"]:
        return 0
    return max(0, int((datetime.fromisoformat(p["locked_until"]) - now()).total_seconds()))


def valid_pin(pin):
    return isinstance(pin, str) and re.fullmatch(r"\d{4}", pin) is not None


@app.middleware("http")
async def require_profile(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and not path.startswith(("/api/public/", "/api/session", "/api/profiles")):
        profile = current_profile(request)
        if not profile:
            return JSONResponse({"detail": "Choisis ton profil"}, status_code=401)
        request.state.pid = profile["id"]
        request.state.profile = profile
    return await call_next(request)


@app.get("/api/session")
def session(request: Request):
    p = current_profile(request)
    return {"profile": public_profile(p) if p else None, "keys": lookup.keys_status()}


@app.get("/api/profiles")
def list_profiles():
    with db.connect() as c:
        rows = c.execute("SELECT * FROM profiles ORDER BY name COLLATE NOCASE").fetchall()
    return [{"id": r["id"], "name": r["name"], "color": r["color"], "locked_for": lock_remaining(r)} for r in rows]


@app.post("/api/profiles", status_code=201)
async def create_profile(request: Request):
    body = await request.json()
    name = " ".join(str(body.get("name", "")).split())[:40]
    if not name:
        raise HTTPException(422, "Nom requis")
    if not valid_pin(body.get("pin")):
        raise HTTPException(422, "Le PIN doit comporter 4 chiffres")
    color = body.get("color") if body.get("color") in PROFILE_COLORS else PROFILE_COLORS[0]
    salt = secrets.token_hex(16)
    with db.connect() as c:
        first = not c.execute("SELECT 1 FROM profiles LIMIT 1").fetchone()
        pid = c.execute("INSERT INTO profiles(name, color, pin_hash, pin_salt, library_token) VALUES (?, ?, ?, ?, ?)",
                        (name, color, hash_pin(body["pin"], salt), salt, secrets.token_urlsafe(9))).lastrowid
        if first:  # the library created before profiles existed belongs to the first profile
            c.execute("UPDATE collections SET profile_id = ? WHERE profile_id IS NULL", (pid,))
        if not c.execute("SELECT 1 FROM collections WHERE profile_id = ?", (pid,)).fetchone():
            c.execute("INSERT INTO collections(profile_id, name) VALUES (?, 'Ma collection')", (pid,))
        profile = dict(c.execute("SELECT * FROM profiles WHERE id = ?", (pid,)).fetchone())
    return logged_in_response(profile, {"profile": public_profile(profile)}, status=201)


@app.post("/api/profiles/{pid}/login")
async def login(pid: int, request: Request):
    pin = str((await request.json()).get("pin", ""))
    with db.connect() as c:
        p = c.execute("SELECT * FROM profiles WHERE id = ?", (pid,)).fetchone()
        if not p:
            raise HTTPException(404, "Profil introuvable")
        wait = lock_remaining(p)
        if wait:
            raise HTTPException(429, f"Profil verrouillé : réessaie dans {max(1, round(wait / 60))} min")
        if valid_pin(pin) and hmac.compare_digest(hash_pin(pin, p["pin_salt"]), p["pin_hash"]):
            c.execute("UPDATE profiles SET failed_attempts = 0, lock_level = 0, locked_until = NULL WHERE id = ?", (pid,))
            return logged_in_response(dict(p), {"profile": public_profile(p)})
        attempts = p["failed_attempts"] + 1
        if attempts >= MAX_ATTEMPTS:
            minutes = min(LOCK_MINUTES * 2 ** p["lock_level"], 24 * 60)
            c.execute("UPDATE profiles SET failed_attempts = 0, lock_level = lock_level + 1, locked_until = ? WHERE id = ?",
                      ((now() + timedelta(minutes=minutes)).isoformat(), pid))
            c.commit()
            raise HTTPException(429, f"Trop d’essais : profil verrouillé pendant {minutes} min")
        c.execute("UPDATE profiles SET failed_attempts = ? WHERE id = ?", (attempts, pid))
        c.commit()
        left = MAX_ATTEMPTS - attempts
        raise HTTPException(401, f"PIN incorrect : encore {left} essai{'s' if left > 1 else ''}")


@app.post("/api/profiles/logout")
def logout():
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE)
    return resp


@app.patch("/api/me")
async def update_me(request: Request):
    body = await request.json()
    p = request.state.profile
    with db.connect() as c:
        if "name" in body:
            name = " ".join(str(body["name"]).split())[:40]
            if not name:
                raise HTTPException(422, "Nom requis")
            c.execute("UPDATE profiles SET name = ? WHERE id = ?", (name, p["id"]))
        if body.get("color") in PROFILE_COLORS:
            c.execute("UPDATE profiles SET color = ? WHERE id = ?", (body["color"], p["id"]))
        if "pin" in body:
            if not hmac.compare_digest(hash_pin(str(body.get("current_pin", "")), p["pin_salt"]), p["pin_hash"]):
                raise HTTPException(403, "PIN actuel incorrect")
            if not valid_pin(body["pin"]):
                raise HTTPException(422, "Le nouveau PIN doit comporter 4 chiffres")
            salt = secrets.token_hex(16)
            c.execute("UPDATE profiles SET pin_hash = ?, pin_salt = ? WHERE id = ?", (hash_pin(body["pin"], salt), salt, p["id"]))
        profile = dict(c.execute("SELECT * FROM profiles WHERE id = ?", (p["id"],)).fetchone())
    return logged_in_response(profile, {"profile": public_profile(profile)})


@app.post("/api/me/delete")
async def delete_me(request: Request):
    body = await request.json()
    p = request.state.profile
    if not hmac.compare_digest(hash_pin(str(body.get("pin", "")), p["pin_salt"]), p["pin_hash"]):
        raise HTTPException(403, "PIN incorrect")
    with db.connect() as c:
        covers = [r["cover"] for r in c.execute(
            "SELECT i.cover FROM items i JOIN collections col ON col.id = i.collection_id WHERE col.profile_id = ?", (p["id"],))]
        c.execute("DELETE FROM profiles WHERE id = ?", (p["id"],))
        db.prune_works(c)
    for cover in covers:
        remove_local_cover(cover)
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE)
    return resp


@app.post("/api/me/regenerate-link")
def regenerate_library_link(request: Request):
    token = secrets.token_urlsafe(9)
    with db.connect() as c:
        c.execute("UPDATE profiles SET library_token = ? WHERE id = ?", (token, request.state.pid))
    return {"library_token": token}


# ---------------------------------------------------------------- collections

def get_collection(c, cid, pid):
    rows = db.fetch_collections(c, pid, "AND col.id = :cid", {"cid": cid})
    if not rows:
        raise HTTPException(404, "Collection introuvable")
    return rows[0]


@app.get("/api/collections")
def list_collections(request: Request):
    with db.connect() as c:
        return db.fetch_collections(c, request.state.pid)


@app.post("/api/collections", status_code=201)
async def create_collection(request: Request):
    body = await request.json()
    name = str(body.get("name", "")).strip()
    if not name:
        raise HTTPException(422, "Nom requis")
    with db.connect() as c:
        cur = c.execute("INSERT INTO collections(profile_id, name, description, media_type, color) VALUES (?, ?, ?, ?, ?)",
                        (request.state.pid, name, body.get("description") or "", body.get("media_type") or "mixed",
                         body.get("color") or "#6b5bff"))
        return get_collection(c, cur.lastrowid, request.state.pid)


@app.patch("/api/collections/{cid}")
async def update_collection(cid: int, request: Request):
    body = await request.json()
    with db.connect() as c:
        get_collection(c, cid, request.state.pid)
        for field in ("name", "description", "media_type", "color"):
            if field in body and (field != "name" or str(body[field]).strip()):
                c.execute(f"UPDATE collections SET {field} = ? WHERE id = ?", (str(body[field]).strip(), cid))
        if "shared" in body:
            token = secrets.token_urlsafe(9) if body["shared"] else None
            c.execute("UPDATE collections SET share_token = ? WHERE id = ?", (token, cid))
        return get_collection(c, cid, request.state.pid)


@app.delete("/api/collections/{cid}", status_code=204)
def delete_collection(cid: int, request: Request):
    with db.connect() as c:
        get_collection(c, cid, request.state.pid)
        covers = [r["cover"] for r in c.execute("SELECT cover FROM items WHERE collection_id = ?", (cid,))]
        c.execute("DELETE FROM collections WHERE id = ?", (cid,))
        db.prune_works(c)
    for cover in covers:
        remove_local_cover(cover)


# ---------------------------------------------------------------- items

def get_item(c, iid, pid):
    rows = db.fetch_items(c, pid, "AND i.id = :iid", {"iid": iid})
    if not rows:
        raise HTTPException(404, "Élément introuvable")
    return rows[0]


def remove_local_cover(cover):
    if cover and cover.startswith("/covers/"):
        (db.COVERS_DIR / Path(cover).name).unlink(missing_ok=True)


async def store_remote_cover(url):
    """Keep a local copy of remote covers so the library never depends on third-party hotlinks."""
    if not url or not url.startswith("http"):
        return url
    content, ext = await lookup.download_image(url)
    if content is None:
        return None if ext == 404 else url
    name = f"{secrets.token_hex(8)}.{ext}"
    (db.COVERS_DIR / name).write_bytes(content)
    return f"/covers/{name}"


def save_tags(c, iid, tags):
    c.execute("DELETE FROM item_tags WHERE item_id = ?", (iid,))
    c.executemany("INSERT INTO item_tags(item_id, tag) VALUES (?, ?)", [(iid, t) for t in db.clean_tags(tags)])


def set_read(c, iid, pid, read):
    if read:
        c.execute("INSERT OR IGNORE INTO item_reads(item_id, profile_id) VALUES (?, ?)", (iid, pid))
    else:
        c.execute("DELETE FROM item_reads WHERE item_id = ? AND profile_id = ?", (iid, pid))


async def autofill_series_status(work_id):
    """First time a series appears, try to fetch its publication status (manga via AniList, TV via TMDB)."""
    with db.connect() as c:
        w = c.execute("SELECT * FROM works WHERE id = ?", (work_id,)).fetchone()
    if not w or w["kind"] != "series" or w["status"] or w["checked"]:
        return
    status = await lookup.series_status(w["name"], w["media_type"])
    with db.connect() as c:
        db.set_work_status(c, work_id, status, auto=bool(status))


def apply_item_extras(c, iid, pid, body, created):
    """Series / standalone work, shared work status, tags and the profile's read flag."""
    if created or {"series", "title", "media_type", "external_id"} & body.keys():
        wid = db.assign_work(c, iid, body["series"] if "series" in body else db.KEEP)
    else:
        wid = c.execute("SELECT work_id FROM items WHERE id = ?", (iid,)).fetchone()["work_id"]
    if "work_status" in body and (not created or body["work_status"]):
        db.set_work_status(c, wid, body["work_status"])
    if "tags" in body:
        save_tags(c, iid, body["tags"])
    if "read" in body:
        set_read(c, iid, pid, bool(body["read"]))
    db.prune_works(c)
    return wid


@app.get("/api/items")
def list_items(request: Request, collection_id: int | None = None):
    with db.connect() as c:
        if collection_id:
            return db.fetch_items(c, request.state.pid, "AND i.collection_id = :cid", {"cid": collection_id})
        return db.fetch_items(c, request.state.pid)


@app.get("/api/items/{iid}")
def read_item(iid: int, request: Request):
    with db.connect() as c:
        return get_item(c, iid, request.state.pid)


@app.post("/api/items", status_code=201)
async def create_item(request: Request):
    body = await request.json()
    pid = request.state.pid
    data = db.clean_item(body)
    if not data.get("title"):
        raise HTTPException(422, "Titre requis")
    with db.connect() as c:
        get_collection(c, body.get("collection_id"), pid)
        # Already in the library: say so, and add it only once the user confirms (two copies, DVD and Blu-ray…).
        dups = [] if body.get("allow_duplicate") else db.find_duplicates(c, pid, data, body.get("series"))
    if dups:
        raise HTTPException(409, {"message": f"« {data['title']} » est déjà dans ta bibliothèque", "duplicates": dups})
    data["cover"] = await store_remote_cover(data.get("cover"))
    data["collection_id"] = body["collection_id"]
    with db.connect() as c:
        cur = c.execute(f"INSERT INTO items({', '.join(data)}) VALUES ({', '.join('?' * len(data))})", list(data.values()))
        wid = apply_item_extras(c, cur.lastrowid, pid, body, created=True)
    await autofill_series_status(wid)
    with db.connect() as c:
        return get_item(c, cur.lastrowid, pid)


@app.patch("/api/items/{iid}")
async def update_item(iid: int, request: Request):
    body = await request.json()
    pid = request.state.pid
    data = db.clean_item(body)
    if "title" in data and not data["title"]:
        raise HTTPException(422, "Titre requis")
    with db.connect() as c:
        old = get_item(c, iid, pid)
        if body.get("collection_id"):
            get_collection(c, body["collection_id"], pid)
            data["collection_id"] = body["collection_id"]
    if "cover" in data and data["cover"] != old["cover"]:
        data["cover"] = await store_remote_cover(data["cover"])
        remove_local_cover(old["cover"])
    with db.connect() as c:
        if data:
            sets = ", ".join(f"{k} = ?" for k in data)
            c.execute(f"UPDATE items SET {sets}, updated_at = datetime('now') WHERE id = ?", [*data.values(), iid])
        wid = apply_item_extras(c, iid, pid, body, created=False)
    await autofill_series_status(wid)
    with db.connect() as c:
        return get_item(c, iid, pid)


@app.delete("/api/items/{iid}", status_code=204)
def delete_item(iid: int, request: Request):
    with db.connect() as c:
        item = get_item(c, iid, request.state.pid)
        c.execute("DELETE FROM items WHERE id = ?", (iid,))
        db.prune_works(c)
    remove_local_cover(item["cover"])


@app.put("/api/items/{iid}/cover")
async def upload_cover(iid: int, request: Request):
    ctype = request.headers.get("content-type", "")
    content = await request.body()
    if not ctype.startswith("image/") or not content or len(content) > 15_000_000:
        raise HTTPException(422, "Image invalide")
    with db.connect() as c:
        old = get_item(c, iid, request.state.pid)
    ext = {"image/png": "png", "image/webp": "webp"}.get(ctype, "jpg")
    name = f"{secrets.token_hex(8)}.{ext}"
    (db.COVERS_DIR / name).write_bytes(content)
    with db.connect() as c:
        c.execute("UPDATE items SET cover = ?, updated_at = datetime('now') WHERE id = ?", (f"/covers/{name}", iid))
        item = get_item(c, iid, request.state.pid)
    remove_local_cover(old["cover"])
    return item


# ---------------------------------------------------------------- works: series & standalone works

def my_items_in_work(c, wid, pid):
    rows = c.execute("""SELECT i.id FROM items i JOIN collections col ON col.id = i.collection_id
                        WHERE i.work_id = ? AND col.profile_id = ?""", (wid, pid)).fetchall()
    if not rows:
        raise HTTPException(404, "Œuvre introuvable")
    return [r["id"] for r in rows]


@app.patch("/api/works/{wid}")
async def update_work(wid: int, request: Request):
    body = await request.json()
    with db.connect() as c:
        my_items_in_work(c, wid, request.state.pid)
        if "status" in body:
            db.set_work_status(c, wid, body["status"])
    return {"ok": True}


@app.post("/api/works/{wid}/read")
async def mark_work_read(wid: int, request: Request):
    read = bool((await request.json()).get("read"))
    with db.connect() as c:
        for iid in my_items_in_work(c, wid, request.state.pid):
            set_read(c, iid, request.state.pid, read)
        return db.fetch_items(c, request.state.pid, "AND i.work_id = :wid", {"wid": wid})


@app.post("/api/works/{wid}/rename")
async def rename_series(wid: int, request: Request):
    """Rename a series for this profile's volumes (other profiles keep theirs)."""
    name = " ".join(str((await request.json()).get("name", "")).split())
    if not name:
        raise HTTPException(422, "Nom requis")
    with db.connect() as c:
        old = c.execute("SELECT status FROM works WHERE id = ?", (wid,)).fetchone()
        ids = my_items_in_work(c, wid, request.state.pid)
        new_wid = None
        for iid in ids:
            new_wid = db.assign_work(c, iid, name)
        new = c.execute("SELECT status FROM works WHERE id = ?", (new_wid,)).fetchone()
        if new_wid != wid and not new["status"] and old["status"]:
            db.set_work_status(c, new_wid, old["status"])
        db.prune_works(c)
        return db.fetch_items(c, request.state.pid, "AND i.work_id = :wid", {"wid": new_wid})


@app.get("/api/tags")
def list_tags(request: Request):
    with db.connect() as c:
        rows = c.execute("""SELECT t.tag, COUNT(*) AS count FROM item_tags t
                            JOIN items i ON i.id = t.item_id JOIN collections col ON col.id = i.collection_id
                            WHERE col.profile_id = ? GROUP BY t.tag ORDER BY count DESC, t.tag""", (request.state.pid,))
        return [dict(r) for r in rows]


# ---------------------------------------------------------------- API keys (pasted in the app)

def key_name(name):
    if name not in lookup.API_KEYS:
        raise HTTPException(404, "Clé inconnue")
    return name


@app.get("/api/keys")
def list_keys():
    return lookup.keys_overview()


@app.post("/api/keys/{name}/check")
async def check_key(name: str, request: Request):
    """Check a pasted value, or the key currently in use when none is given."""
    body = await request.json()
    value = lookup.clean_key(key_name(name), body.get("value")) or lookup.key(name)
    if not value:
        raise HTTPException(422, "Colle d’abord une clé")
    ok, message = await lookup.check_key(name, value)
    return {"ok": ok, "message": message}


@app.put("/api/keys/{name}")
async def save_key(name: str, request: Request):
    """Verify then store a key; an empty value removes the stored key (the .env one, if any, applies again)."""
    value = lookup.clean_key(key_name(name), (await request.json()).get("value"))
    message = "Clé retirée de l’app."
    if value:
        ok, message = await lookup.check_key(name, value)
        if ok is False:
            raise HTTPException(422, message)
    with db.connect() as c:
        if value:
            db.set_setting(c, f"key:{name}", value)
        else:
            c.execute("DELETE FROM settings WHERE key = ?", (f"key:{name}",))
    return {"message": message, "keys": lookup.keys_overview(), "status": lookup.keys_status()}


# ---------------------------------------------------------------- lookup

@app.get("/api/lookup/barcode/{code}")
async def lookup_barcode(code: str, type: str | None = None):
    candidates, warnings = await lookup.lookup_barcode(code, type or None)
    return {"candidates": candidates, "warnings": warnings}


@app.get("/api/lookup/discogs")
async def lookup_discogs(id: str):
    candidates = await lookup.discogs_lookup(id)
    if candidates is None:
        raise HTTPException(400, "Identifiant Discogs non reconnu : colle le numéro (249504, r249504, m13814) "
                                 "ou le lien de la page discogs.com.")
    return {"candidates": candidates}


@app.get("/api/lookup/search")
async def lookup_search(q: str, type: str = "book"):
    candidates, missing_key = await lookup.search(q, type)
    return {"candidates": candidates, "missing_key": missing_key}


# ---------------------------------------------------------------- export

@app.get("/api/export.csv")
def export_csv(request: Request):
    with db.connect() as c:
        items = db.fetch_items(c, request.state.pid)
        names = {col["id"]: col["name"] for col in db.fetch_collections(c, request.state.pid)}
    buf = io.StringIO()
    fields = ["id", "collection", "series", *db.ITEM_FIELDS, "work_status", "read", "tags", "created_at", "updated_at"]
    writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for it in items:
        writer.writerow({**it, "collection": names.get(it["collection_id"]), "tags": ", ".join(it["tags"])})
    return Response("﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="billybrary.csv"'})


# ---------------------------------------------------------------- public sharing

@app.get("/api/public/{token}")
def public_view(token: str):
    with db.connect() as c:
        owner = c.execute("SELECT id, name FROM profiles WHERE library_token = ?", (token,)).fetchone()
        if owner:
            cols = db.fetch_collections(c, owner["id"], "AND col.share_token IS NOT NULL")
            title = f"Bibliothèque de {owner['name']}"
            pid = owner["id"]
        else:
            col = c.execute("SELECT id, profile_id FROM collections WHERE share_token = ?", (token,)).fetchone()
            if not col:
                raise HTTPException(404, "Lien de partage invalide ou désactivé")
            pid = col["profile_id"]
            cols = db.fetch_collections(c, pid, "AND col.id = :cid", {"cid": col["id"]})
            title = cols[0]["name"]
        ids = {col["id"] for col in cols}
        items = [i for i in db.fetch_items(c, pid) if i["collection_id"] in ids]
    public_cols = [{k: col[k] for k in ("id", "name", "description", "media_type", "color", "item_count")}
                   for col in cols]
    for it in items:
        for f in PRIVATE_FIELDS:
            it.pop(f, None)
    return {"title": title, "collections": public_cols, "items": items}


# ---------------------------------------------------------------- pages & files

app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/covers/{name}")
def cover_file(name: str):
    path = db.COVERS_DIR / Path(name).name
    if not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.get("/p/{token}")
def public_page(token: str):
    return FileResponse(STATIC / "public.html")


@app.get("/manifest.webmanifest")
def manifest():
    return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")
