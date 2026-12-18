# Music Collection

A searchable list of CDs, live CDs, DVDs, Blu-rays and Plex videos. Everything that gets published is in `site/`.

## Add an item

Add a line anywhere in `site/collection.json`; the site does the sorting. Every line except the last ends with a comma.

```json
{"number": 1786, "type": "CD", "title": "Example Album", "year": 2026, "artists": ["First Artist", "Second Artist"], "genre": ["MPB"], "tracks": ["First Song", "Second Song"]},
```

- **Required:** `number`, `type`, `title`, `artists`. Types are `CD`, `Live CD`, `MD`, `DVD`, `Blu-ray` and `Plex`.
- **Optional:** `year`, `genre`, `signed` (`true`), `musicians`, `composer`, `label`, `discs`, `country`, `location`, `notes`, `date`, `venue`, `city`, `link`, `barcode`, `tracks`.
- **Two albums on one disc:** give both the same number, and add an `id` to the second, such as `"id": "cd-1786-2"`.

Imported tracks are in `site/tracks.json`. For new items, put `tracks` in the item itself.

## Add a cover

Save a JPEG in `site/covers/` named after the item: `cd-1786.jpg`, `livecd-12.jpg`, `md-12.jpg`, `dvd-12.jpg`, `bluray-12.jpg` or `plex-12.jpg`.
If the item has an `id`, use that: `cd-1786-2.jpg`.

## Check for mistakes

```bash
python3 tools/check.py
```

## Publish a change

```bash
git add -A
```

```bash
git commit -m "Update collection"
```

```bash
git push
```

GitHub runs the same check, then updates https://rpmenezes.github.io/MusicCollection/ a minute or two later. If the check finds a mistake, the site stays as it was and GitHub emails you.

## See it on this Mac

Double-click `Open Collection.command`. Keep the window it opens while you use the site. Or, in a terminal:

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory site
```

Then open http://localhost:8765. Double-clicking `index.html` doesn't work, because browsers don't let a page opened as a file read the collection.

## Where the data came from

`tools/import_pedia.py` made the first version from the CDpedia and DVDpedia exports. Don't run it again: it would overwrite later edits.
