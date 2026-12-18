#!/usr/bin/env python3
"""Looks up tracks and years online for items that lack them.

Only collects answers into a cache file; changes nothing in site/.
Usage: lookup_tracks.py CACHE.json musicbrainz|deezer
Safe to stop and restart: finished lookups are skipped.
"""
import json, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
PREFIX = {"CD": "cd", "Live CD": "livecd", "MD": "md", "DVD": "dvd", "Blu-ray": "bluray", "Plex": "plex"}
last = 0.0


def fetch(url, gap=0.0):
    global last
    for attempt in range(40):
        if gap:
            time.sleep(max(0, last + gap - time.time()))
            last = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "MusicCollectionSite/1.0 (personal catalogue)"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {}
            time.sleep(min(10, float(e.headers.get("Retry-After") or 1)))
        except Exception:
            time.sleep(2)
    raise RuntimeError("no answer from " + url.split("/")[2])


def mb(path, **params):
    return fetch("https://musicbrainz.org/ws/2/" + path + "?" + urllib.parse.urlencode({**params, "fmt": "json"}), 1.05)


def norm(s):
    s = unicodedata.normalize("NFD", s.lower().replace("&", "and").replace("ø", "o"))
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"\((live|ao vivo|remaster\w*|deluxe.*?|bonus.*?)\)|\[.*?\]", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def alike(a, b):
    a, b = norm(a), norm(b)
    return SequenceMatcher(None, a, b).ratio() if a and b else 0


def digits(s):
    return re.sub(r"\D", "", s or "").lstrip("0")


def quote(s):
    return '"' + re.sub(r'(["\\])', r"\\\1", s) + '"'


def credit(o):
    return "".join(c["name"] + c.get("joinphrase", "") for c in o.get("artist-credit", []))


def musicbrainz(todo, cache, save):
    # 1. barcodes, 25 to a request
    want = {}
    for i, it, _ in todo:
        if digits(it.get("barcode")):
            want.setdefault(digits(it["barcode"]), []).append(i)
    codes = [c for c in want if "bar:" + c not in cache]
    for k in range(0, len(codes), 25):
        part = codes[k:k + 25]
        forms = sorted({f for c in part for f in (c, c.zfill(12), c.zfill(13))})
        hits = mb("release/", query="barcode:(" + " OR ".join(forms) + ")", limit=100).get("releases", [])
        for c in part:
            cache["bar:" + c] = [{"id": h["id"], "title": h["title"], "artist": credit(h), "date": h.get("date")}
                                 for h in hits if digits(h.get("barcode")) == c]
        save()
    print("barcodes found", sum(bool(cache["bar:" + c]) for c in want), "of", len(want), flush=True)
    # 2. title and artist, 10 to a request: releases for tracks, release groups for years
    def named(it):
        return it["type"] == "CD" and it["artists"][0] not in ("Various", "Vários")

    def search(kind, field, jobs, keep):
        jobs = [(i, it) for i, it in jobs if kind + ":" + i not in cache]
        for k in range(0, len(jobs), 10):
            part = jobs[k:k + 10]
            q = " OR ".join(f"({field}:{quote(it['title'])} AND artist:{quote(it['artists'][0])})" for _, it in part)
            hits = mb(kind + "/", query=q, limit=100).get(kind + "s", [])
            for i, it in part:
                cache[kind + ":" + i] = [keep(h) for h in hits if alike(h["title"], it["title"]) >= .9
                                         and max(alike(credit(h), a) for a in it["artists"] + [", ".join(it["artists"])]) >= .8]
            save()

    by_code = lambda it: cache.get("bar:" + digits(it.get("barcode")), [])
    search("release-group", "releasegroup", [(i, it) for i, it, _ in todo if named(it) and "year" not in it],
           lambda h: {"title": h["title"], "artist": credit(h), "type": h.get("primary-type"), "first": h.get("first-release-date")})
    search("release", "release", [(i, it) for i, it, n in todo if named(it) and n and not by_code(it)],
           lambda h: {"id": h["id"], "title": h["title"], "artist": credit(h), "date": h.get("date") or "9999", "status": h.get("status"),
                      "format": [m.get("format") for m in h.get("media", [])], "count": h.get("track-count")})
    print("titles searched", flush=True)
    # 3. the track lists themselves, CDs first (the collection is in that order)
    for i, it, _ in todo:
        best = by_code(it) or sorted(cache.get("release:" + i, []), key=lambda h: (h["status"] != "Official", "CD" not in h["format"], h["date"]))
        for h in best[:1]:
            if "rel:" + h["id"] not in cache:
                r = mb("release/" + h["id"], inc="recordings+artist-credits+release-groups")
                cache["rel:" + h["id"]] = {
                    "title": r.get("title"), "artist": credit(r), "first": r.get("release-group", {}).get("first-release-date"),
                    "media": [[[t["title"], credit(t)] for t in m.get("tracks", [])] for m in r.get("media", [])]}
                save()
    print("finished", flush=True)


def deezer(todo, cache, save):
    api = "https://api.deezer.com/"

    def one(job):
        i, it, no_tracks = job
        if not no_tracks or it["type"] != "CD" or i in cache:
            return
        album, how = {}, "barcode"
        if it.get("barcode"):
            for form in (digits(it["barcode"]).zfill(12), digits(it["barcode"]).zfill(13)):
                album = fetch(api + "album/upc:" + form)
                if "id" in album:
                    break
        if "id" not in album:
            how = "title"
            various = it["artists"][0] in ("Various", "Vários")
            hits = fetch(api + "search/album?" + urllib.parse.urlencode({"q": it["title"] if various else f"{it['artists'][0]} {it['title']}", "limit": 10})).get("data", [])
            good = [h for h in hits if alike(h["title"], it["title"]) >= .9 and not various
                    and max(alike(h["artist"]["name"], a) for a in it["artists"]) >= .85]
            album = fetch(f"{api}album/{good[0]['id']}") if good else {}
        found = None
        if "id" in album:
            t = fetch(f"{api}album/{album['id']}/tracks?limit=300").get("data", [])
            found = {"how": how, "title": album["title"], "artist": album["artist"]["name"], "type": album.get("record_type"),
                     "tracks": [[x["title"], x["artist"]["name"], x["disk_number"]] for x in t]}
        cache[i] = found

    with ThreadPoolExecutor(4) as ex:  # Deezer allows 50 requests in 5 seconds
        for n, _ in enumerate(ex.map(one, todo)):
            if n % 100 == 0:
                save()
    print("deezer found", sum(bool(v) for v in cache.values()), "of", len(cache))


def main():
    file, source = Path(sys.argv[1]), sys.argv[2]
    cache = json.loads(file.read_text()) if file.exists() else {}
    tracks = json.loads((SITE / "tracks.json").read_text())
    todo = []
    for it in json.loads((SITE / "collection.json").read_text()):
        i = it.get("id") or f"{PREFIX[it['type']]}-{it['number']}"
        no_tracks = i not in tracks and not it.get("tracks")
        if no_tracks or "year" not in it:
            todo.append((i, it, no_tracks))
    save = lambda: file.write_text(json.dumps(dict(cache), ensure_ascii=False))
    try:
        {"musicbrainz": musicbrainz, "deezer": deezer}[source](todo, cache, save)
    finally:
        save()


if __name__ == "__main__":
    main()
