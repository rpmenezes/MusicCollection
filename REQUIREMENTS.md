# Music Collection Site: Requirements

Status: first version built 2026-12-18, not yet published. Items marked **(proposed)** are suggestions, not yet agreed.

## Purpose

Search for an album, artist or song and get a list of matching items, each with its number, so it can be found on the shelf or on the computer.

## How it works

- The collection is a JSON file, edited by hand.
- Pushing the change updates the site. The site itself is view-only.
- The site is public, at an address that isn't advertised. It must contain no server paths, loan records or private notes.
- Hosted on GitHub Pages at rpmenezes.github.io/MusicCollection, from a public repository, with a `noindex` tag.

## Items

- Every item has a number, whatever its medium: CD, Live CD, MD, DVD, Blu-ray or Plex video.
- Each type has its own number sequence, so CD 12 and DVD 12 are different items. Two albums on one disc share a number; the second has its own `id`.
- The type and number are how an item is located. Existing numbers are kept exactly as they are.
- An item can have many artists. A compilation lists all of its artists, and searching for any of them finds it.
- Live CDs are their own collection, separate from CDs and MDs.
- There are no MDs yet; they will be added later. The site shows an MDs tab once there is one. MDs are treated like CDs, but are generally live concerts, so they usually have a date and venue.
- Plex videos are numbered by hand.

### Fields in `collection.json`

| Field | Required | Notes |
|---|---|---|
| `number` | yes | Unique within its type |
| `type` | yes | `CD`, `Live CD`, `MD`, `DVD`, `Blu-ray`, `Plex` |
| `title` | yes | |
| `year` | no | Missing from 410 of the imported items |
| `artists` | yes | A list, so one or many |
| `genre` | no | **(proposed)** A list, so an item can have more than one |
| `signed` | no | `true` if signed; left out otherwise |
| `barcode` | no | **(proposed)** Helps find the exact release |
| `date`, `venue`, `city` | no | **(proposed)** For concerts |
| `tracks` | no | **(proposed)** Typed by hand when no service has them |

Example:

```json
{
  "number": 1,
  "type": "CD",
  "title": "Example Album",
  "year": 1997,
  "artists": ["First Artist", "Second Artist"],
  "genre": ["Rock"],
  "signed": true,
  "barcode": "0000000000000"
}
```

More fields can be added later without changing existing items.

## Search

- One box that searches titles, artists and songs as you type.
- Every result shows the item's type and number together, such as `CD 12`.
- **(proposed)** A song match also shows which track matched.
- **(proposed)** Ignores capitals and accents, so `joao` finds `João`.

## Tracks

- Imported from CDpedia and DVDpedia into `tracks.json`, which song search uses.
- New items can list their own `tracks`.
- Missing tracks and years were looked up on MusicBrainz and Deezer in December 2026; the rest were not found there or could not be matched safely.

## Covers

- Imported from CDpedia and DVDpedia as small copies in `site/covers`, named after the item (`cd-12.jpg`).
- Your own image can be added or swapped in the same way.
- If there is no cover, a placeholder is shown.

## Display

- Follows the style of rpmenezes.github.io.
- A list with columns: cover, number, type, artists, title, year.
- Sorted by type, then number, by default. **(proposed)** Click a column heading to sort by it.
- Filter by type, genre, decade, artist and signed.
- **(proposed)** Click an item to see its full details and tracks.
- Switch between a list, a grid of covers and statistics.
- Clicking an artist, or a genre, decade, type or artist in the statistics, shows the matching items.

## Open questions

1. Are the two DVDs numbered 584 duplicates, or is one really Volume Three, number 585?
