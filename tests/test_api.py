import json
import sqlite3

import httpx
import pytest
from fastapi.testclient import TestClient

from app import db, lookup, main


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DATA_DIR", tmp_path)
    monkeypatch.setattr(db, "COVERS_DIR", tmp_path / "covers")
    for k in ("TMDB_API_KEY", "SCANDEX_TOKEN", "RAWG_API_KEY", "BGG_TOKEN", "GOOGLE_BOOKS_API_KEY", "DISCOGS_TOKEN"):
        monkeypatch.delenv(k, raising=False)

    async def no_download(url):
        return None, 0  # network error -> keep remote URL

    async def no_status(name, media_type):
        return None
    monkeypatch.setattr(lookup, "download_image", no_download)
    monkeypatch.setattr(lookup, "series_status", no_status)
    return tmp_path


@pytest.fixture
def client(env):
    with TestClient(main.app) as c:
        yield c


def new_profile(client, name="Alice", pin="1234"):
    r = client.post("/api/profiles", json={"name": name, "pin": pin})
    assert r.status_code == 201, r.text
    return r.json()["profile"]


def collection_id(client, name="Ma collection"):
    return next(c["id"] for c in client.get("/api/collections").json() if c["name"] == name)


def new_item(client, **kw):
    body = {"collection_id": collection_id(client), "title": "Dune", "media_type": "book", **kw}
    r = client.post("/api/items", json=body)
    assert r.status_code == 201, r.text
    return r.json()


# ---------------------------------------------------------------- profiles & PIN

def test_requires_profile(client):
    assert client.get("/api/collections").status_code == 401
    assert client.get("/api/session").json()["profile"] is None
    assert client.post("/api/profiles", json={"name": "X", "pin": "12a4"}).status_code == 422
    assert client.post("/api/profiles", json={"name": "", "pin": "1234"}).status_code == 422


def test_first_profile_adopts_existing_library(env):
    with TestClient(main.app) as c:
        with db.connect() as conn:  # library created before profiles existed
            cid = conn.execute("INSERT INTO collections(name) VALUES ('Ancienne')").lastrowid
            conn.execute("INSERT INTO items(collection_id, title) VALUES (?, 'Dorohedoro')", (cid,))
        new_profile(c)
        assert [x["name"] for x in c.get("/api/collections").json()] == ["Ancienne"]
        assert c.get("/api/items").json()[0]["title"] == "Dorohedoro"
        c.post("/api/profiles/logout")
        new_profile(c, "Bob", "0000")
        assert [x["name"] for x in c.get("/api/collections").json()] == ["Ma collection"]
        assert c.get("/api/items").json() == []


def test_pin_is_hashed_and_attempts_are_limited(client, env):
    alice = new_profile(client)
    client.post("/api/profiles/logout")
    raw = sqlite3.connect(env / "billybrary.db").execute("SELECT pin_hash FROM profiles").fetchone()[0]
    assert "1234" not in raw and len(raw) == 64

    url = f"/api/profiles/{alice['id']}/login"
    for left in (4, 3, 2, 1):
        r = client.post(url, json={"pin": "9999"})
        assert r.status_code == 401 and f"encore {left} essai" in r.json()["detail"]
    r = client.post(url, json={"pin": "9999"})
    assert r.status_code == 429 and "5 min" in r.json()["detail"]
    assert client.post(url, json={"pin": "1234"}).status_code == 429  # locked, even with the right PIN
    assert client.get("/api/profiles").json()[0]["locked_for"] > 0

    with db.connect() as conn:  # lock expires
        conn.execute("UPDATE profiles SET locked_until = '2000-01-01T00:00:00+00:00'")
    for _ in range(5):
        r = client.post(url, json={"pin": "0000"})
    assert r.status_code == 429 and "10 min" in r.json()["detail"]  # second lock doubles

    with db.connect() as conn:
        conn.execute("UPDATE profiles SET locked_until = NULL")
    assert client.post(url, json={"pin": "1234"}).status_code == 200
    assert client.get("/api/session").json()["profile"]["name"] == "Alice"


def test_change_pin_and_delete_profile(client):
    new_profile(client)
    new_item(client)
    assert client.patch("/api/me", json={"pin": "5678", "current_pin": "0000"}).status_code == 403
    assert client.patch("/api/me", json={"pin": "5678", "current_pin": "1234", "name": "Alicia"}).status_code == 200
    assert client.get("/api/session").json()["profile"]["name"] == "Alicia"
    assert client.post("/api/me/delete", json={"pin": "1234"}).status_code == 403
    assert client.post("/api/me/delete", json={"pin": "5678"}).status_code == 200
    assert client.get("/api/profiles").json() == []


def test_profiles_are_isolated(client):
    new_profile(client)
    item = new_item(client)
    cid = collection_id(client)
    client.post("/api/profiles/logout")
    new_profile(client, "Bob", "0000")
    assert client.get("/api/items").json() == []
    assert client.get(f"/api/items/{item['id']}").status_code == 404
    assert client.patch(f"/api/items/{item['id']}", json={"title": "x"}).status_code == 404
    assert client.patch(f"/api/collections/{cid}", json={"name": "x"}).status_code == 404
    assert client.post("/api/items", json={"collection_id": cid, "title": "x"}).status_code == 404


# ---------------------------------------------------------------- items, series, work status, reads

def test_item_crud(client):
    new_profile(client)
    item = new_item(client, creators="Frank Herbert", year="1965", rating=9, tags=["SF", " sf ", "Culte"],
                    price="12,50", status="bogus")
    assert item["year"] == 1965 and item["rating"] == 5 and item["price"] == 12.5
    assert item["status"] == "owned" and item["tags"] == ["culte", "sf"] and item["read"] is False
    r = client.patch(f"/api/items/{item['id']}", json={"notes": "Relire", "tags": ["à lire"], "read": True})
    assert r.json()["notes"] == "Relire" and r.json()["tags"] == ["à lire"] and r.json()["read"] is True
    assert client.patch(f"/api/items/{item['id']}", json={"title": " "}).status_code == 422
    assert client.get("/api/tags").json() == [{"tag": "à lire", "count": 1}]
    assert client.delete(f"/api/items/{item['id']}").status_code == 204
    assert client.get(f"/api/items/{item['id']}").status_code == 404


def test_adding_an_item_already_in_the_library(client):
    new_profile(client)
    dune = new_item(client, creators="Frank Herbert", barcode="9782266320481")

    def add(**kw):
        return client.post("/api/items", json={"collection_id": collection_id(client), "media_type": "book", **kw})

    r = add(title=" DUNE ")  # same title, whatever the case and spaces
    assert r.status_code == 409
    detail = r.json()["detail"]
    assert "déjà dans ta bibliothèque" in detail["message"] and [d["id"] for d in detail["duplicates"]] == [dune["id"]]
    assert add(title="Autre titre", barcode="09782266320481").status_code == 409  # same barcode, any type
    assert len(client.get("/api/items").json()) == 1  # nothing added without confirmation
    assert add(title="Dune", creators="Frank Herbert", allow_duplicate=True).status_code == 201  # a 2nd copy, confirmed

    # Told apart by creator, type, volume, series or source record.
    assert add(title="Dune", creators="Brian Herbert").status_code == 201
    assert add(title="Dune", media_type="movie", external_id="tmdb:movie:841").status_code == 201
    assert add(title="Dune", media_type="movie", external_id="tmdb:movie:438631").status_code == 201  # the remake
    new_item(client, title="Tome 1", series="One Piece", volume=1)
    assert add(title="Tome 1", series="One Piece", volume=2).status_code == 201
    assert add(title="Tome 1", series="Naruto", volume=1).status_code == 201
    assert add(title="À l'aube d'une grande aventure", series="one piece", volume="1").status_code == 409
    new_item(client, title="Twin Peaks", media_type="tv", external_id="tmdb:tv:1920", series="Twin Peaks", volume=1)
    assert add(title="Twin Peaks – Saison 1", media_type="tv", external_id="tmdb:tv:1920").status_code == 409
    assert add(title="Twin Peaks – Saison 2", media_type="tv", external_id="tmdb:tv:1920", volume=2).status_code == 201

    client.post("/api/profiles/logout")  # another profile's library is not looked at
    new_profile(client, "Bob", "0000")
    assert add(title="Dune").status_code == 201


def test_series_volumes_status_and_reads(client):
    new_profile(client)
    v1 = new_item(client, title="Tome 1", series="One Piece", volume="1", work_status="ongoing")
    v2 = new_item(client, title="Tome 2", series="  one piece ", volume=2)
    assert v1["work_id"] == v2["work_id"] and v2["series"] == "One Piece" and v2["work_status"] == "ongoing"
    assert v1["volume"] == 1

    # Status belongs to the series and is shared by every profile owning it.
    client.post("/api/profiles/logout")
    new_profile(client, "Bob", "0000")
    b1 = new_item(client, title="Tome 1", series="One Piece", volume=1)
    assert b1["work_id"] == v1["work_id"] and b1["work_status"] == "ongoing"
    assert client.patch(f"/api/works/{b1['work_id']}", json={"status": "ended"}).status_code == 200
    client.patch(f"/api/items/{b1['id']}", json={"read": True})

    client.post("/api/profiles/logout")
    client.post("/api/profiles/1/login", json={"pin": "1234"})
    mine = client.get("/api/items").json()
    assert {i["work_status"] for i in mine} == {"ended"}
    assert not any(i["read"] for i in mine)  # Bob's read flag is his own

    done = client.post(f"/api/works/{v1['work_id']}/read", json={"read": True}).json()
    assert len(done) == 2 and all(i["read"] for i in done)

    # Renaming only moves this profile's volumes; the status follows.
    renamed = client.post(f"/api/works/{v1['work_id']}/rename", json={"name": "One Piece (édition originale)"}).json()
    assert {i["series"] for i in renamed} == {"One Piece (édition originale)"} and renamed[0]["work_status"] == "ended"

    # Leaving the series turns the item back into a standalone work.
    solo = client.patch(f"/api/items/{v2['id']}", json={"series": ""}).json()
    assert solo["series"] is None and solo["work_id"] != renamed[0]["work_id"]
    assert client.patch("/api/works/99999", json={"status": "ended"}).status_code == 404


def test_series_status_is_fetched_once(client, monkeypatch):
    calls = []

    async def fake_status(name, media_type):
        calls.append(name)
        return "ended"
    monkeypatch.setattr(lookup, "series_status", fake_status)
    new_profile(client)
    v1 = new_item(client, title="T1", series="Dorohedoro", volume=1)
    new_item(client, title="T2", series="Dorohedoro", volume=2)
    assert v1["work_status"] == "ended" and v1["work_status_auto"] is True and calls == ["Dorohedoro"]


def test_steelbook_field(client):
    new_profile(client)
    m = new_item(client, media_type="movie", title="Inception", steelbook=True, cast_members="Leonardo DiCaprio")
    assert m["steelbook"] == 1 and m["cast_members"] == "Leonardo DiCaprio"
    assert client.patch(f"/api/items/{m['id']}", json={"steelbook": None}).json()["steelbook"] is None
    assert client.patch(f"/api/items/{m['id']}", json={"steelbook": "no"}).json()["steelbook"] == 0


# ---------------------------------------------------------------- sharing, covers, export

def test_collections_and_sharing(client):
    me = new_profile(client)
    col = client.post("/api/collections", json={"name": "Jeux", "media_type": "boardgame"}).json()
    new_item(client, collection_id=col["id"], title="Catan", media_type="boardgame",
             notes="secret", price=40, location="Salon", tags=["famille"], read=True)
    new_item(client, title="Livre privé")
    token = client.patch(f"/api/collections/{col['id']}", json={"shared": True}).json()["share_token"]

    pub = client.get(f"/api/public/{token}").json()
    assert pub["title"] == "Jeux" and [i["title"] for i in pub["items"]] == ["Catan"]
    assert not {"notes", "price", "read", "location"} & pub["items"][0].keys()
    lib = client.get(f"/api/public/{me['library_token']}").json()
    assert lib["title"] == "Bibliothèque de Alice" and [c["name"] for c in lib["collections"]] == ["Jeux"]

    client.patch(f"/api/collections/{col['id']}", json={"shared": False})
    assert client.get(f"/api/public/{token}").status_code == 404
    assert client.get(f"/p/{token}").status_code == 200
    assert client.delete(f"/api/collections/{col['id']}").status_code == 204


def test_cover_upload_replaces_file(client, env):
    new_profile(client)
    item = new_item(client)
    cover = client.put(f"/api/items/{item['id']}/cover", content=b"\xff\xd8fakejpeg" * 50,
                       headers={"content-type": "image/jpeg"}).json()["cover"]
    assert cover.startswith("/covers/") and client.get(cover).status_code == 200
    r2 = client.put(f"/api/items/{item['id']}/cover", content=b"\x89PNG" * 80, headers={"content-type": "image/png"})
    assert r2.json()["cover"].endswith(".png") and not (env / "covers" / cover.split("/")[-1]).exists()


def test_export_csv(client):
    new_profile(client)
    new_item(client, tags=["a", "b"], series="Dune", volume=1, read=True)
    text = client.get("/api/export.csv").content.decode("utf-8-sig")
    assert text.splitlines()[0].startswith("id,collection,series,media_type,title")
    assert "Dune" in text and "a, b" in text and "True" in text


# ---------------------------------------------------------------- lookups (network mocked)

def mock_network(monkeypatch, handler):
    monkeypatch.setattr(lookup, "_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler),
                                                                     follow_redirects=True))


def test_upc_movie_steelbook_tmdb_and_cache(client, monkeypatch):
    new_profile(client)
    monkeypatch.setenv("TMDB_API_KEY", "k")
    calls = []

    def handler(req):
        calls.append(req.url.host)
        if req.url.host == "api.upcitemdb.com":
            return httpx.Response(200, json={"items": [{"title": "Inception (Blu-ray + DVD) [Steelbook]",
                                                        "category": "Media > DVDs & Videos", "images": ["http://img/x.jpg"]}]})
        if req.url.path == "/3/search/multi":
            assert req.url.params["query"] == "Inception"
            return httpx.Response(200, json={"results": [{"media_type": "movie", "id": 27205, "title": "Inception",
                                                          "release_date": "2010-07-15", "overview": "Dom Cobb…",
                                                          "poster_path": "/p.jpg"}]})
        if req.url.path == "/3/movie/27205":
            return httpx.Response(200, json={"status": "Released", "runtime": 148, "genres": [{"name": "Action"}],
                                             "credits": {"crew": [{"job": "Director", "name": "Christopher Nolan"}],
                                                         "cast": [{"name": "Leonardo DiCaprio"}]}})
        return httpx.Response(404)
    mock_network(monkeypatch, handler)

    r = client.get("/api/lookup/barcode/5051889012345?type=movie").json()
    best, raw = r["candidates"][0], r["candidates"][-1]
    assert r["warnings"] == []
    assert best["title"] == "Inception" and best["format"] == "Blu-ray" and best["steelbook"] == 1
    assert best["creators"] == "Christopher Nolan" and best["cast_members"] == "Leonardo DiCaprio"
    assert best["work_status"] == "ended" and best["external_id"] == "tmdb:movie:27205" and best["year"] == 2010
    assert raw["source"] == "UPCitemdb"  # the retail hit stays available as a choice

    calls.clear()
    client.get("/api/lookup/barcode/5051889012345?type=movie")
    assert "api.upcitemdb.com" not in calls  # served from the local cache


def test_upc_daily_limit_and_missing_tmdb_key(client, monkeypatch):
    new_profile(client)
    mock_network(monkeypatch, lambda req: httpx.Response(429) if req.url.host == "api.upcitemdb.com" else httpx.Response(404))
    r = client.get("/api/lookup/barcode/0883929140855?type=movie").json()
    assert r["candidates"] == [] and set(r["warnings"]) == {"upc_limit", "tmdb_missing"}
    with db.connect() as conn:  # a rate-limit answer must not be cached
        assert conn.execute("SELECT COUNT(*) FROM lookup_cache WHERE key LIKE 'upcitemdb:%'").fetchone()[0] == 0


def test_mybluray_disc_enriched_by_tmdb_and_logged(client, monkeypatch, caplog):
    new_profile(client)
    monkeypatch.setenv("TMDB_API_KEY", "k")
    hosts = []

    def handler(req):
        hosts.append(req.url.host)
        if req.url.host == "mybluray.fr":
            code = req.url.path.rsplit("/", 1)[-1]
            if code == "3701432042251":
                return httpx.Response(200, json={
                    "title": "Twin Peaks - From Z to A (Série)", "title_vo": "Twin Peaks", "annee": "1990",
                    "categorie": "Série", "media": "Blu-ray", "edition": "Steelbook", "isbn": 3701432042251,
                    "acteurs": ["Kyle MacLachlan", "Sheryl Lee"], "editeur": "Paramount",
                    "image": "https://images.epagine.fr/x.jpg", "source": "https://www.dvdfr.com/dvd/x"})
            return httpx.Response(200, json={"title": "Tilo Koto", "isbn": 0})  # unrelated record for unknown codes
        if req.url.path == "/3/search/multi":
            assert req.url.params["query"] == "Twin Peaks"  # original title, not the French box-set name
            return httpx.Response(200, json={"results": [
                {"media_type": "tv", "id": 1, "name": "Twin Peaks", "first_air_date": "2017-05-21"},
                {"media_type": "tv", "id": 1920, "name": "Twin Peaks", "first_air_date": "1990-04-08", "poster_path": "/tp.jpg"},
                {"media_type": "movie", "id": 9, "title": "Twin Peaks: Fire Walk with Me", "release_date": "1992-05-16"}]})
        if req.url.path.startswith("/3/tv/"):
            return httpx.Response(200, json={"status": "Ended", "created_by": [{"name": "David Lynch"}]})
        return httpx.Response(404)
    mock_network(monkeypatch, handler)

    with caplog.at_level("INFO", logger="billybrary.lookup"):
        r = client.get("/api/lookup/barcode/3701432042251?type=movie").json()
    best, raw = r["candidates"][0], r["candidates"][-1]
    assert best["external_id"] == "tmdb:tv:1920" and best["year"] == 1990  # closest year wins, movies excluded
    assert best["media_type"] == raw["media_type"] == "tv"  # a series box set is not a film
    assert best["work_status"] == "ended" and best["creators"] == "David Lynch"
    assert best["format"] == "Blu-ray" and best["steelbook"] == 1 and best["barcode"] == "3701432042251"
    assert best["cover"] == "https://images.epagine.fr/x.jpg"  # the edition's own sleeve
    assert raw["source"] == "MyBluray (DVDFr)" and raw["title"] == "Twin Peaks - From Z to A"
    assert not any(k.startswith("_") for c in r["candidates"] for k in c)
    assert "api.upcitemdb.com" not in hosts  # quota spared when MyBluray knows the disc
    assert "mybluray=1" in caplog.text and "tmdb=« Twin Peaks » -> 1" in caplog.text  # 2017 revival dropped: other era

    # The type remembered on the add screen only orders results: a disc scanned as a board game is still found.
    r = client.get("/api/lookup/barcode/3701432042251?type=boardgame").json()
    assert r["candidates"][0]["external_id"] == "tmdb:tv:1920"

    # Title search in the TV tab only proposes series.
    r = client.get("/api/lookup/search?type=tv&q=Twin Peaks").json()
    assert {c["media_type"] for c in r["candidates"]} == {"tv"} and len(r["candidates"]) == 2

    # An unrelated record returned for an unknown code is ignored, then UPCitemdb is asked.
    r = client.get("/api/lookup/barcode/0000000000000?type=movie").json()
    assert r["candidates"] == [] and "api.upcitemdb.com" in hosts


def test_tv_series_move_out_of_films_once(env):
    db.init()
    with db.connect() as c:
        c.execute("DELETE FROM settings WHERE key = 'migrated:tv'")  # a library from before the TV type
        cid = c.execute("INSERT INTO collections(name) VALUES ('Vidéo')").lastrowid
        ids = [c.execute("INSERT INTO items(collection_id, media_type, title, barcode, external_id) VALUES (?, 'movie', ?, ?, ?)",
                         (cid, t, b, x)).lastrowid for t, b, x in [("Twin Peaks - From Z to A", "3701432042251", None),
                                                                  ("Severance", None, "tmdb:tv:95396"),
                                                                  ("Heat", "3333", "tmdb:movie:949")]]
        c.execute("INSERT INTO lookup_cache VALUES ('mybluray:3701432042251', ?, '2999-01-01')",
                  (json.dumps({"title": "Twin Peaks", "categorie": "Série"}),))
        for i in ids:
            db.assign_work(c, i)
        c.execute("UPDATE works SET status = 'ended' WHERE id = (SELECT work_id FROM items WHERE id = ?)", (ids[0],))
    db.init()
    with db.connect() as c:
        rows = c.execute("SELECT i.media_type, w.media_type AS wtype, w.status FROM items i JOIN works w ON w.id = i.work_id "
                         "ORDER BY i.id").fetchall()
        assert [tuple(r) for r in rows] == [("tv", "tv", "ended"), ("tv", "tv", None), ("movie", "movie", None)]
        c.execute("UPDATE items SET media_type = 'movie' WHERE id = ?", (ids[1],))  # the user's own choice
    db.init()
    with db.connect() as c:
        assert c.execute("SELECT media_type FROM items WHERE id = ?", (ids[1],)).fetchone()[0] == "movie"


DISCOGS_RELEASE = {
    "id": 7662722, "master_id": 13814, "title": "Nevermind", "year": 2008,
    "artists": [{"name": "Nirvana (2)", "anv": "", "join": ""}], "labels": [{"name": "DGC", "catno": "0720642442524"}],
    "formats": [{"name": "CD", "qty": "1", "descriptions": ["Album", "Reissue"]}], "genres": ["Rock"], "styles": ["Grunge"],
    "tracklist": [{"position": "1", "type_": "track", "title": "Smells Like Teen Spirit", "duration": "5:01"},
                  {"position": "2", "type_": "track", "title": "In Bloom", "duration": "4:14"}],
    "identifiers": [{"type": "Barcode", "value": "7 20642 44252 4"}, {"type": "Matrix / Runout", "value": "x"}],
    "images": [{"type": "secondary", "uri": "https://i.discogs.com/back.jpg"}, {"type": "primary", "uri": "https://i.discogs.com/front.jpg"}],
    "uri": "https://www.discogs.com/release/7662722-Nirvana-Nevermind",
}
DISCOGS_MASTER = {"id": 13814, "title": "Nevermind", "year": 1991, "artists": [{"name": "Nirvana (2)"}],
                  "tracklist": DISCOGS_RELEASE["tracklist"], "images": [{"type": "primary", "uri": "https://i.discogs.com/m.jpg"}],
                  "genres": ["Rock"], "styles": ["Grunge"], "uri": "https://www.discogs.com/master/13814-Nirvana-Nevermind"}


def test_discogs_cd_by_barcode_and_by_title(client, monkeypatch):
    new_profile(client)
    monkeypatch.setenv("DISCOGS_TOKEN", "tok")
    calls = []

    def handler(req):
        calls.append(req.url.path)
        if req.url.host != "api.discogs.com":
            return httpx.Response(404)
        assert req.headers["authorization"] == "Discogs token=tok"
        if req.url.path == "/database/search" and "barcode" in req.url.params:
            return httpx.Response(200, json={"results": [
                {"id": 9825820, "master_id": 0, "title": "Megadeth - '99 Woodstock", "format": ["CD", "Unofficial Release"],
                 "community": {"have": 18}},  # a bootleg reusing the barcode
                {"id": 7662722, "master_id": 13814, "title": "Nirvana - Nevermind", "format": ["CD", "Album"],
                 "community": {"have": 15463}},
                {"id": 1820636, "master_id": 13814, "title": "Nirvana - Nevermind", "format": ["CD"], "community": {"have": 12149}}]})
        if req.url.path == "/database/search":
            assert req.url.params["q"] == "nevermind" and req.url.params["format"] == "CD"
            return httpx.Response(200, json={"results": [
                {"id": 1820636, "master_id": 13814, "title": "Nirvana - Nevermind", "year": "1991", "format": ["CD", "Album"],
                 "label": ["DGC", "Geffen"], "barcode": ["720642442524"], "uri": "/release/1820636"}]})
        if req.url.path == "/releases/7662722":
            return httpx.Response(200, json=DISCOGS_RELEASE)
        if req.url.path == "/masters/13814":
            return httpx.Response(200, json=DISCOGS_MASTER)
        return httpx.Response(404)
    mock_network(monkeypatch, handler)

    r = client.get("/api/lookup/barcode/0720642442524").json()
    assert len(r["candidates"]) == 1  # the bootleg is dropped, one entry per album
    cd = r["candidates"][0]
    assert (cd["title"], cd["creators"], cd["year"], cd["subtitle"]) == ("Nevermind", "Nirvana", 1991, "Édition de 2008")
    assert (cd["media_type"], cd["format"], cd["publisher"], cd["barcode"]) == ("music", "CD", "DGC", "0720642442524")
    assert cd["cover"] == "https://i.discogs.com/front.jpg" and cd["external_id"] == "discogs:master:13814"
    assert cd["description"].startswith("1. Smells Like Teen Spirit (5:01)\n2. In Bloom") and cd["runtime"] == 9
    assert "/prod/trial/lookup" not in calls  # UPCitemdb quota spared

    calls.clear()
    client.get("/api/lookup/barcode/0720642442524")
    assert "/database/search" not in calls and "/releases/7662722" not in calls  # cached

    r = client.get("/api/lookup/search?type=music&q=nevermind").json()
    album = r["candidates"][0]
    assert (album["title"], album["year"], album["publisher"], album["format"]) == ("Nevermind", 1991, "DGC", "CD")
    assert "barcode" not in album and album["cover"] == "https://i.discogs.com/m.jpg"  # not necessarily the user's pressing


def test_discogs_cd_by_id(client, monkeypatch):
    new_profile(client)
    assert lookup.parse_discogs_id("[r7662722]") == ("release", 7662722)
    assert lookup.parse_discogs_id("https://www.discogs.com/fr/master/13814-Nirvana-Nevermind") == ("master", 13814)
    assert lookup.parse_discogs_id("nevermind") is None
    vinyl = {**DISCOGS_RELEASE, "id": 1, "year": 1991, "formats": [{"name": "Vinyl", "qty": "1"}], "identifiers": []}
    compilation = {**DISCOGS_RELEASE, "id": 2, "master_id": None, "title": "Now 1", "artists": [{"name": "Various"}]}
    pages = {"/releases/7662722": DISCOGS_RELEASE, "/masters/13814": {**DISCOGS_MASTER, "main_release": 1},
             "/releases/1": vinyl, "/releases/2": compilation}
    mock_network(monkeypatch, lambda req: httpx.Response(200, json=pages[req.url.path]) if req.url.path in pages
                 else httpx.Response(404))

    # A release: that exact pressing (barcode, label, format), with the album's original year.
    cd = client.get("/api/lookup/discogs?id=7662722").json()["candidates"][0]
    assert (cd["title"], cd["creators"], cd["year"], cd["subtitle"]) == ("Nevermind", "Nirvana", 1991, "Édition de 2008")
    assert (cd["format"], cd["publisher"], cd["barcode"]) == ("CD", "DGC", "720642442524")
    # A master: the album. Its main release is the vinyl, so no format, and no barcode either.
    album = client.get("/api/lookup/discogs?id=m13814").json()["candidates"][0]
    assert (album["title"], album["year"], album["publisher"], album["external_id"]) == ("Nevermind", 1991, "DGC", "discogs:master:13814")
    assert "format" not in album and "barcode" not in album and album["cover"] == "https://i.discogs.com/m.jpg"
    various = client.get("/api/lookup/discogs?id=r2").json()["candidates"][0]
    assert various["creators"] == "Artistes divers" and various["external_id"] == "discogs:release:2"
    assert client.get("/api/lookup/discogs?id=99").json() == {"candidates": []}
    r = client.get("/api/lookup/discogs?id=nevermind")
    assert r.status_code == 400 and "Identifiant Discogs" in r.json()["detail"]


def test_scandex_game_barcode_completed_by_rawg(client, monkeypatch):
    new_profile(client)
    hosts = []

    def handler(req):
        hosts.append(req.url.host)
        if req.url.host == "scandex.gamery.app":
            if req.headers.get("authorization") != "sx-token":
                return httpx.Response(401, json={"error": "Authorization token is not valid."})
            if req.url.params["value"] == "0045496420048":
                return httpx.Response(200, json={"id": 87859, "source": "import", "igdb_metadata": {
                    "id": 26758, "name": "Super Mario Odyssey", "platform": {"id": 130, "name": "Nintendo Switch"}}})
            if req.url.params["value"] == "3307216000001":
                return httpx.Response(200, json={"id": 178182, "source": "import", "status": "unmatched", "igdb_metadata": None})
            return httpx.Response(404, json={"message": "This barcode does not exist yet."})
        if req.url.host == "api.rawg.io":
            assert req.url.params["search"] == "Super Mario Odyssey"
            return httpx.Response(200, json={"results": [{
                "name": "Super Mario Odyssey", "released": "2017-10-27", "background_image": "https://media.rawg.io/smo.jpg",
                "slug": "super-mario-odyssey", "genres": [{"name": "Platformer"}],
                "platforms": [{"platform": {"name": "Nintendo Switch"}}, {"platform": {"name": "Wii U"}}]}]})
        return httpx.Response(404)
    mock_network(monkeypatch, handler)

    # No token: ScanDex is not asked, and scanning a game says why it is not recognised.
    r = client.get("/api/lookup/barcode/0045496420048?type=videogame").json()
    assert "scandex.gamery.app" not in hosts and "scandex_missing" in r["warnings"]

    monkeypatch.setenv("SCANDEX_TOKEN", "sx-token")
    monkeypatch.setenv("RAWG_API_KEY", "rawg")
    hosts.clear()
    r = client.get("/api/lookup/barcode/0045496420048?type=videogame").json()
    best, raw = r["candidates"][0], r["candidates"][-1]
    assert r["warnings"] == [] and "api.upcitemdb.com" not in hosts  # ScanDex knows it: no UPCitemdb quota spent
    assert (best["title"], best["format"], best["year"], best["genre"]) == ("Super Mario Odyssey", "Nintendo Switch", 2017, "Platformer")
    assert best["cover"] == "https://media.rawg.io/smo.jpg" and best["barcode"] == "0045496420048"
    assert best["source"] == "RAWG + ScanDex"
    assert (raw["source"], raw["title"], raw["format"]) == ("ScanDex", "Super Mario Odyssey", "Nintendo Switch")
    with db.connect() as conn:  # only the title and platform are kept, not the IGDB ids
        cached = json.loads(conn.execute("SELECT value FROM lookup_cache WHERE key = 'scandex:0045496420048'").fetchone()[0])
    assert cached == {"name": "Super Mario Odyssey", "platform": "Nintendo Switch"}

    hosts.clear()
    client.get("/api/lookup/barcode/0045496420048?type=videogame")
    assert "scandex.gamery.app" not in hosts  # served from the local cache

    # Known but not matched to a game yet, or unknown: the other barcode sources take over.
    for code in ("3307216000001", "3307216999999"):
        hosts.clear()
        r = client.get(f"/api/lookup/barcode/{code}?type=videogame").json()
        assert r["candidates"] == [] and "scandex.gamery.app" in hosts and "api.upcitemdb.com" in hosts

    assert client.post("/api/keys/SCANDEX_TOKEN/check", json={"value": "sx-token"}).json()["ok"] is True
    r = client.post("/api/keys/SCANDEX_TOKEN/check", json={"value": "wrong"}).json()
    assert r["ok"] is False and "Authorization token is not valid." in r["message"]


def test_isbn_lookup_detects_series(client, monkeypatch):
    new_profile(client)
    bnf = ('<r xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:o="http://www.openarchives.org/OAI/2.0/oai_dc/">'
           '<o:dc><dc:title>Dorohedoro. 1 (Chaos éd.) / Q-Hayashida</dc:title>'
           '<dc:creator>Hayashida, Kyū (1977-....). Auteur du texte</dc:creator></o:dc></r>')
    mock_network(monkeypatch, lambda req: httpx.Response(200, text=bnf) if req.url.host == "catalogue.bnf.fr"
                 else httpx.Response(404))
    c = client.get("/api/lookup/barcode/9782302104945").json()["candidates"][0]
    assert (c["series"], c["volume"], c["title"], c["creators"]) == ("Dorohedoro", 1, "Dorohedoro – Tome 1", "Kyū Hayashida")


def test_api_keys_pasted_checked_and_saved(client, monkeypatch):
    assert client.get("/api/keys").status_code == 401  # profiles only
    new_profile(client)
    monkeypatch.setenv("RAWG_API_KEY", "env-rawg-key-0001")
    seen = []

    def handler(req):
        if req.url.host == "api.themoviedb.org":
            seen.append(req.url.params.get("api_key"))
            ok = req.url.params.get("api_key") == "good0123456789abcd"
            return httpx.Response(200 if ok else 401, json={} if ok else {"status_message": "Invalid API key"})
        return httpx.Response(404)
    mock_network(monkeypatch, handler)

    keys = {k["name"]: k for k in client.get("/api/keys").json()}
    assert keys["TMDB_API_KEY"]["configured"] is False
    assert keys["RAWG_API_KEY"]["source"] == "env" and keys["RAWG_API_KEY"]["masked"] == "••••0001"
    assert "env-rawg-key-0001" not in json.dumps(keys)  # never sent back in full

    r = client.post("/api/keys/TMDB_API_KEY/check", json={"value": "bad"}).json()
    assert r["ok"] is False and "Invalid API key" in r["message"]
    r = client.put("/api/keys/TMDB_API_KEY", json={"value": "bad"})
    assert r.status_code == 422 and not lookup.key("TMDB_API_KEY")  # a refused key is not saved

    r = client.put("/api/keys/TMDB_API_KEY", json={"value": '  TMDB_API_KEY="good0123456789abcd" '}).json()
    assert seen[-1] == "good0123456789abcd"  # pasted junk is cleaned
    assert r["status"]["tmdb"] is True and lookup.key("TMDB_API_KEY") == "good0123456789abcd"
    saved = {k["name"]: k for k in r["keys"]}["TMDB_API_KEY"]
    assert saved["source"] == "app" and saved["masked"] == "••••abcd"
    assert client.post("/api/keys/TMDB_API_KEY/check", json={}).json()["ok"] is True  # checks the stored key

    # A key saved in the app wins over .env; removing it falls back to .env.
    monkeypatch.setattr(lookup, "check_key", lambda n, v: _ok())
    client.put("/api/keys/RAWG_API_KEY", json={"value": "app-rawg-key-0002"})
    assert lookup.key("RAWG_API_KEY") == "app-rawg-key-0002"
    client.put("/api/keys/RAWG_API_KEY", json={"value": ""})
    assert lookup.key("RAWG_API_KEY") == "env-rawg-key-0001"
    assert client.put("/api/keys/NOPE", json={"value": "x"}).status_code == 404


async def _ok():
    return True, "ok"


def test_helpers():
    assert lookup.isbn13("2070612759") == "9782070612758"
    assert lookup.classify("Inception (Blu-ray) Steelbook", "") == ("movie", "Blu-ray", 1)
    assert lookup.classify("Alien [DVD]", "") == ("movie", "DVD", None)
    assert lookup.classify("Dune 4K Ultra HD", "") == ("movie", "Blu-ray 4K", None)
    assert lookup.clean_title("Interstellar 4K Ultra HD + Blu-ray Steelbook") == "Interstellar"
    assert lookup.parse_series("Naruto Vol. 3")[:2] == ("Naruto", 3)
    assert lookup.parse_series("Le Petit Prince") is None
    assert lookup.parse_season("Breaking Bad: Season 1") == ("Breaking Bad", 1)
    assert db.norm("  L'Attaque des Titans ! ") == "l attaque des titans"
    assert json.loads(json.dumps(db.clean_item({"steelbook": "oui", "volume": "2,5"}))) == {"steelbook": 1, "volume": 2.5}
