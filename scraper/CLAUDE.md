# The scraper (`scraper/`)

Rules for changing the scraper. How it works is in [`Architecture.md`](../Architecture.md): read it
before you change what is found, read or kept. Terms are in [`GLOSSARY.md`](../GLOSSARY.md).

**A coffee is flagged or read wrong?** Follow
[`docs/improving-extraction-rules.md`](../docs/improving-extraction-rules.md).

## Binding rules

1. **Never guess a fact.** What a page doesn't state, or states in two conflicting ways, stays
   missing, and the coffee is flagged. A gap is visible; a wrong price goes unnoticed.
2. **No AI in the scrape** ([ADR 0001](../docs/adr/0001-no-ai-in-extraction.md)). AI may only help a
   person write better rules.
3. **A bad run never drops good data.** A coffee counts as delisted only when discovery finished
   cleanly without finding it. Every other path keeps the stored entries, including any new early
   return or `except`.
4. **`origin`, `process` and `roast_type` hold only our own English values**, never the shop's text.
   An unknown origin stays missing; an unknown process is `other`. A new country goes into
   `data/coffee_origins.yaml`, a new process or roast type into `normalize.py` and
   `data/products.schema.yaml`. Each also needs its labels in `src/lib/i18n.ts`.
5. **Every change to the logic comes with a test**, and a rule that reads a new page brings that page
   as a fixture, so a later change for another shop can't break it unseen.
6. **One request at a time per shop.** Every fetch for a roaster waits on its shared `throttle`: most
   shops are small and on shared hosting. Don't use crawl4ai's `arun_many()`; it skips the throttle
   and returns pages in another order.

## Where a change goes

| Change | Code | Test |
|---|---|---|
| A fact on a page is missed or misread | `rules.py` | `test_rules.py`, page in `fixtures/` |
| Shop-platform data, our fixed values, what isn't coffee | `normalize.py` | `test_normalize.py` |
| Spelling of a country or region | `data/coffee_origins.yaml` | `test_normalize.py` |
| Which links are products, paging, fetching | `discovery.py` | `test_discovery.py` |
| What is kept or dropped, the run itself | `scrape.py` | `test_scrape.py`, `test_flagged.py` |
| Files in `data/` and their format | `storage.py`, the two `*.schema.yaml` | `test_storage.py` |
| Annotations, run summary, flagged report | `reporting.py` | `test_reporting.py`, `test_flagged.py` |
| The weekly check of the roasters' websites | `check_links.py` | `test_check_links.py` |
| Health issues, drops in coffees read | `roaster_health.py`, `data_quality.py` | `test_roaster_health.py`, `test_data_quality.py` |

The tests need no network. `conftest.py` has the fake crawler and pages, and makes every
`asyncio.sleep` instant.

**Two filters can take real coffees off the site:**
- **Non-coffee words** (`is_coffee()`): a stored coffee whose name matches is removed on the next run,
  without the 21 days a flagged coffee gets, and even when the shop can't be read. Check a new word
  against the names in `data/products.yaml`.
- **Link filters** (`looks_like_product_link()`): a coffee whose link is filtered out counts as
  delisted. That is why path segments match whole, not as substrings. When in doubt let the link
  through: that costs one page read.

**Dependencies:** after editing `pyproject.toml`, run `uv lock --directory scraper`. CI and the daily
scrape stop when `uv.lock` doesn't match it.

## Trying a change

The command is in the root [`CLAUDE.md`](../CLAUDE.md#commands).

- `--data-dir` copies the stored data there on first use and writes only to the copy. Without it, the
  run stops: only the daily workflow changes the real `data/`, with `--write`. Delete the folder to
  start again from the real data.
- Use absolute paths: `--directory scraper` makes relative ones start in `scraper/`.
- `compare_versions.py --pages DIR` compares your rules with `origin/main` on saved shop pages, without
  network. Put its first line and its news list in the PR of every rule change.
- `--only` takes part of a roaster's name. Leave it out for a full run. With `--data-dir`, the command
  fails when a chosen roaster isn't `ok` or none has that name.
- `roaster_health.py --dry-run` prints which issues it would open, update or close. It and
  `data_quality.py` always use the real `data/`, not the copy.

## Roaster options (`roasters.yaml`)

Checked against [`roasters.schema.yaml`](../roasters.schema.yaml) on every run: one malformed entry or
duplicate key stops the whole run, before anything is scraped. The steps for a new roaster are in the
root [`CLAUDE.md`](../CLAUDE.md#adding-a-new-roaster).

| Key | Use |
|---|---|
| `slug` | The name in lowercase with hyphens. Every scraped file is keyed by it, so changing it cuts the roaster off from its stored coffees and price history. |
| `url` | The roaster's website, for links on our site. |
| `scrape_url` | Where discovery starts. Use the listing that shows every coffee, which is often not the homepage. |
| `extra_scrape_urls` | More listings, for a shop with no single page that lists every coffee. If one can't be read in full, the run is `partial`. |
| `metadata.city` | The roaster's Slovak town, required. The scraper doesn't use it, but the map can't place a roaster without it. |
| `scraper: playwright` | Opens pages in a browser, for a shop that builds them with JavaScript. |
| `language: sk` | Asks for Slovak pages, for a shop that otherwise answers with translated names. Not used with `scraper: playwright`. Compare the coffees' links before and after: a shop without Slovak pages may switch them to another language. |
| `crawl_delay` | Seconds between requests, when the shop's `robots.txt` has a `Crawl-delay` above 1. Check it for every new roaster. A shop too slow to read in 15 minutes stays in `other-roasters.yaml`. |
| `roast_type_urls` | Listing per roast type (`espresso`, `filter`, `nespresso`, `drip-bag`), for a shop that shows the roast type only by category. Used when neither the page nor the name states it. It adds no coffees: the same listing must also be reachable from `scrape_url` or `extra_scrape_urls`. |
| `selectors` | CSS selectors (`name`, `price`, `weight`) for a shop no shared rule can read. Each must match the element that holds only that fact. When `price` and `weight` match an element for every size, in the same order, each pair is a pack. `sizes` matches the buttons that choose the size: the browser clicks each one and reads `price` and `weight` again. It needs both of them, `scraper: playwright` and a page that updates at once. |
| `accept_delist_before` | Quoted `"YYYY-MM-DD"`. Accepts a real catalogue change that keeps being reported as `suspect`: coffees last seen before that date may be dropped. First check that the old links are dead and that discovery finds the whole current catalogue, because a listing that shows only part of it looks the same. Remove the key after one good run. |

## Health and quality checks

A roaster that can't be read keeps its old data and the run still succeeds, so a broken shop is easy
to miss. These show it:

- **Run summary and annotations** (`reporting.py`): every roaster's status, a warning for each one that
  isn't `ok`, and an error from the third such run in a row (with `--only`, just for the roasters it read). `data_quality.py` adds the totals and
  their change.
- **"Flagged coffees: <date>" issue** (`build_flagged_report()`): every page the rules couldn't read in
  full, except pages in `data/checked_pages.yaml`, which somebody has read and which don't state the fact.
  Coffees shown as "Roast not stated" are listed apart from those off the site. Published coffees called a
  blend but read with one origin come first, until their page is in that file as `one_origin`. Each run opens a new one and closes the last.
- **"Roaster health: <name>" issue** (`roaster_health.py`): one open issue per roaster that
  - was not `ok` for 3 or more runs in a row,
  - is `ok` but has no published coffee, or
  - is `ok` or `partial` but far fewer of its coffees are read: less than half of the highest number in the last 14
    days, and at least 3 fewer (`find_drop()` in `data_quality.py`).

  Each run updates the issue's text without commenting. The issue closes once the roaster is `ok` and
  none of these hold, or when it leaves `roasters.yaml`. One or two failed runs neither open nor close
  one. A shop that really removed most of its coffees raises an issue too, which closes by itself
  after 14 days. Issues that `github-actions[bot]` didn't open are ignored.
- **"Roaster links to check" issue** (`check_links.py`, weekly): each `url` in `roasters.yaml` and
  `other-roasters.yaml` that is dead, moved to another domain or down. Sites that refuse scripts, and
  Facebook and Instagram, are listed apart and don't open the issue. It closes when nothing is dead, moved
  or down. `--dry-run` opens the links but only prints the text.

The numbers behind them are in `data/scrape_status.yaml` and `data/quality_history.csv`, explained in
[`Architecture.md`](../Architecture.md#histories-and-health).
