#!/usr/bin/env python3
"""One-time import of the CDpedia/DVDpedia exports.

Writes site/collection.json, site/tracks.json and site/covers/*.jpg.
It OVERWRITES collection.json and tracks.json, so it refuses to run once they
exist unless you pass --force. Edits made by hand would be lost.
"""
import json, plistlib, re, sys
from collections import Counter, defaultdict
from datetime import timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
SOURCES = [  # type shown on the site, id prefix, export
    ("CD", "cd", "CDs/CDs.cdpedia"),
    ("Live CD", "livecd", "LiveCDs/LiveCDs.cdpedia"),
    ("DVD", "dvd", "DVDs/DVD.dvdpedia"),
    ("Blu-ray", "bluray", "BluRays/BluRay.dvdpedia"),
    ("Plex", "plex", "Plex Videos/Plex Videos.dvdpedia"),
]
# Names that contain a comma but are one artist.
ONE_ARTIST = ["Medeski, Martin & Wood"]
# Notes worth showing publicly. The rest are catalogue codes or file details.
KEEP_NOTES = {"CD": {"66", "125", "510", "1194", "1394", "1765"},
              "DVD": {"246", "329", "991", "992", "994"}}
GENRE_FIX = {"hard Rock": "Hard Rock", "Psycodelic Rock": "Psychedelic Rock",
             "Psychodelic Rock": "Psychedelic Rock", "Rock Prog.": "Progressive Rock",
             "Rock'n Roll": "Rock & Roll", "Choro": "Chorinho"}
MOJIBAKE = re.compile("[·‡ÈÍÎÏ„Û˙ÁÌ‚Ù¸ˆ‰ˇ¯ÂÊËÒ¡…”]")


def load(path):
    raw = (path / "info.xml").read_bytes()
    raw = re.sub(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]", b"", raw)
    return {k: v for k, v in plistlib.loads(raw).items() if isinstance(v, dict)}


def clean(s):
    return re.sub(r"\s+", " ", str(s or "").replace("\\n", " ")).strip()


def fix_accents(s):
    """LiveCDs text was Latin-1 read as Mac Roman: 'Esbjˆrn' -> 'Esbjörn'."""
    if not MOJIBAKE.search(s):
        return s
    try:
        return s.encode("mac_roman").decode("cp1252")
    except UnicodeError:
        return s


def names(s):
    s = clean(s)
    for i, n in enumerate(ONE_ARTIST):
        s = s.replace(n, f"\0{i}\0")
    out = []
    for part in re.split(r"[,;]| / ", s):
        part = re.sub("\0(\\d+)\0", lambda m: ONE_ARTIST[int(m[1])], part).strip()
        if part in ("Jr.", "Jr") and out:
            out[-1] += " Jr."
        elif part and part not in out:
            out.append(part)
    return out


def people(s):
    """Split on commas that are not inside brackets: 'A (Sax, Flute), B (Bass)'."""
    return [p for p in (x.strip(" .") for x in re.split(r"[,;]\s*(?![^()]*\))", clean(s))) if p]


def year(x):
    for f in ("releaseDate", "originalReleaseDate", "theatrical"):
        if f in x:
            return (x[f] + timedelta(hours=3)).year  # undo timezone shift at midnight
    m = re.search(r"year:\s*(\d{4})", x.get("comments", ""), re.I)
    if m:
        return int(m[1])
    m = re.findall(r"\b(19[4-9]\d|20[0-2]\d)\b", x["title"]) if x.get("format") else []
    return int(m[0]) if m else None


def track_list(x):
    if x.get("tracks"):
        out = []
        for t in sorted(x["tracks"], key=lambda t: t["position"]):
            a = ", ".join(names(t.get("artist", "")))
            name = clean(t["name"])
            if name:
                out.append(f"{name} ({a})" if a and a != clean(x.get("artist")) else name)
        return out
    for f in ("comments", "summary"):  # DVDs: numbered lists typed into the notes
        hits = re.findall(r"^\s*\d{1,2}\s*[.\-)]\s*(\S.*)$", x.get(f, ""), re.M)
        if len(hits) >= 4:
            return [clean(h) for h in hits]
        lines = [clean(l) for l in x.get(f, "").split("\n") if l.strip()]
        if f == "summary" and len(lines) >= 6 and max(map(len, lines)) < 70 \
                and sum(map(len, lines)) / len(lines) < 35:
            return lines
    return []


def convert(kind, prefix, path, report):
    data = load(ROOT / path)
    seen, items, tracks, covers = Counter(), [], {}, []
    for key, x in sorted(data.items(), key=lambda kv: (int(kv[1]["collectionID"]), int(kv[0]))):
        n = x["collectionID"]
        seen[n] += 1
        base = f"{prefix}-{n}"
        item_id = base if seen[n] == 1 else f"{base}-{seen[n]}"
        fix = fix_accents if kind == "Live CD" else (lambda s: s)
        title = re.sub(r"\s*\(Copy\)$", "", fix(clean(x["title"])))
        artists = names(fix(x.get("artist") or x.get("director")))
        item = {"number": int(n), "type": kind, "title": title, "year": year(x), "artists": artists}
        if item["year"] is None:
            del item["year"]
        if item_id != base:
            item["id"] = item_id
        genre = list(dict.fromkeys(GENRE_FIX.get(g, g) for g in names(fix(x.get("genre", "")))))
        if genre:
            item["genre"] = genre

        credit = []
        if kind == "Live CD":
            credit = people(fix(x.get("custom4", "")))
        else:
            for f in ("conductor", "custom1", "custom2", "starring"):
                if not (kind == "Plex" and f == "custom1"):
                    credit += people(x.get(f, ""))
            if "Classical" in genre:
                credit += people(x.get("producer", ""))
        credit = [c for c in dict.fromkeys(credit) if c not in artists]
        if credit:
            item["musicians"] = credit
        composer = [c for c in names(x.get("composer", "")) if c not in artists]
        if composer:
            item["composer"] = composer
        if kind != "Live CD" and clean(x.get("label") or x.get("studio")):
            item["label"] = clean(x.get("label") or x.get("studio"))
        if str(x.get("discs", "")).isdigit() and int(x["discs"]) > 1:
            item["discs"] = int(x["discs"])
        if x.get("country"):
            item["country"] = clean(x["country"])
        if re.search(r"signed|autogra", x.get("comments", ""), re.I):
            item["signed"] = True
        if "Shelf" in x.get("location", ""):
            item["location"] = clean(x["location"])
        if n in KEEP_NOTES.get(kind, ()) and x.get("comments"):
            item["notes"] = clean(x["comments"])
        if kind == "Plex" and x.get("links"):
            item["link"] = x["links"][0]["url"]
        if clean(x.get("upc")):
            item["barcode"] = clean(x["upc"])
        items.append(item)

        t = [fix(s) for s in track_list(x)]
        if t:
            tracks[item_id] = t
        src = ROOT / path / "Covers" / f"{key}.jpg"
        if src.exists():
            covers.append((src, item_id))
    report(kind, items, tracks, covers, seen)
    return items, tracks, covers


def save_cover(job):
    from PIL import Image, ImageOps
    src, item_id = job
    try:
        im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
        im.thumbnail((400, 400))
        im.save(SITE / "covers" / f"{item_id}.jpg", quality=80, optimize=True, progressive=True)
    except Exception as e:
        return f"{src}: {e}"


def report(kind, items, tracks, covers, seen):
    missing = sorted(set(range(1, max(i["number"] for i in items) + 1)) - {i["number"] for i in items})
    print(f"{kind:8} {len(items):5} items  {len(tracks):5} with tracks ({sum(map(len, tracks.values()))})"
          f"  {len(covers):5} covers  no year: {sum('year' not in i for i in items)}"
          f"  signed: {sum('signed' in i for i in items)}  shared numbers: {sum(c > 1 for c in seen.values())}"
          f"  unused numbers: {missing or 'none'}")


def main():
    out, tout = SITE / "collection.json", SITE / "tracks.json"
    if out.exists() and "--force" not in sys.argv:
        sys.exit("collection.json already exists. This import would overwrite your edits; use --force if you mean it.")
    (SITE / "covers").mkdir(parents=True, exist_ok=True)
    items, tracks, covers = [], {}, []
    for src in SOURCES:
        i, t, c = convert(*src, report)
        items += i; tracks.update(t); covers += c
    line = lambda o: json.dumps(o, ensure_ascii=False)
    out.write_text("[\n" + ",\n".join(line(i) for i in items) + "\n]\n", encoding="utf-8")
    tout.write_text("{\n" + ",\n".join(f"{line(k)}: {line(v)}" for k, v in tracks.items()) + "\n}\n", encoding="utf-8")
    if "--no-covers" not in sys.argv:
        from concurrent.futures import ProcessPoolExecutor
        with ProcessPoolExecutor() as ex:
            bad = [e for e in ex.map(save_cover, covers, chunksize=20) if e]
        print("covers failed:", bad or "none")


if __name__ == "__main__":
    main()
