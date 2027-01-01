# Issue 652: weekly digest and archive pages

## Goal

Replace per-coffee RSS notifications with one bilingual feed item per finished
ISO week, and publish immutable English and Slovak pages for each finished week
from 2026-W53 onward.

## Rules

- Reuse `buildDigest` for the rolling digest and archived week calculations.
- An archive ends on Sunday and reads only price history through that date,
  including coffees no longer present in `products.yaml`.
- Keep corrections and new-roaster/reread exclusions identical to This week.
- Generate no page or item for the running week; keep the newest ten finished
  weeks in each feed.
- Link the current page to its latest archive, and expose the language-specific
  RSS feed.

## Validation

Cover date boundaries, late price observations, delisted coffees and
corrections in unit tests; assert feed items, language, GUIDs and dates; test
the archive pages at phone and desktop widths and include an accessibility
scan. Run the repository checks and capture requested real-data screenshots.
