#!/usr/bin/env python3
"""Checks collection.json and tracks.json. Run before publishing; exits 1 on a mistake."""
import json, sys
from collections import Counter
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
TYPES = {"CD": "cd", "Live CD": "livecd", "MD": "md", "DVD": "dvd", "Blu-ray": "bluray", "Plex": "plex"}
LISTS = ("artists", "genre", "musicians", "composer", "tracks")
KNOWN = {"number", "type", "title", "year", "id", "label", "discs", "country", "signed", "location", "notes",
         "link", "barcode", "date", "venue", "city", *LISTS}
errors = []


def read(name):
    text = (SITE / name).read_text(encoding="utf-8")
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        lines = text.split("\n")
        sys.exit(f"{name} is not valid JSON near line {e.lineno}: {e.msg}\n"
                 f"  {lines[e.lineno - 1][:160]}\nA missing or extra comma there, or on the line before, is the usual cause.")


items, tracks = read("collection.json"), read("tracks.json")
ids = Counter()
for pos, it in enumerate(items, 1):
    name = f"Item {pos} ({it.get('type', '?')} {it.get('number', '?')}, {it.get('title', 'no title')})"
    if it.get("type") not in TYPES:
        errors.append(f"{name}: type must be one of {', '.join(TYPES)}")
    if type(it.get("number")) is not int:
        errors.append(f"{name}: number must be a plain number without quotes")
    if not it.get("title"):
        errors.append(f"{name}: title is missing")
    if not it.get("artists"):
        errors.append(f"{name}: artists is missing")
    for f in LISTS:
        if f in it and not (isinstance(it[f], list) and all(isinstance(v, str) for v in it[f])):
            errors.append(f'{name}: {f} must be a list, like ["First", "Second"]')
    if "year" in it and not (type(it["year"]) is int and 1900 <= it["year"] <= 2100):
        errors.append(f"{name}: year must be a four-digit number without quotes")
    for f in set(it) - KNOWN:
        errors.append(f"{name}: unknown field '{f}'")
    ids[it.get("id") or f"{TYPES.get(it.get('type'))}-{it.get('number')}"] += 1
for i, n in ids.items():
    if n > 1:
        errors.append(f'{i} is used by {n} items. If they share a disc, add "id": "{i}-2" to the second one; otherwise change a number.')
for i in tracks:
    if i not in ids:
        errors.append(f"tracks.json has tracks for {i}, which is not in the collection")
if errors:
    sys.exit("\n".join(errors[:30]) + f"\n\n{len(errors)} problem(s) found.")
print(f"OK: {len(items)} items, {sum('tracks' in i for i in items) + len(tracks)} with tracks.")
