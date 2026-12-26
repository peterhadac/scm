import argparse
import asyncio
import csv
import os
import re
import shutil
import time
from contextlib import AsyncExitStack
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urljoin, urlparse

import jsonschema
import yaml
from bs4 import BeautifulSoup
from crawl4ai import (
    AsyncWebCrawler,
    BrowserConfig,
    CacheMode,
    CrawlerRunConfig,
)
from crawl4ai.async_configs import HTTPCrawlerConfig
from crawl4ai.async_crawler_strategy import AsyncHTTPCrawlerStrategy

from normalize import HTML_PARSER, _UniqueKeyLoader, is_coffee, strip_diacritics
from rules import COFFEE, UNCLEAR, PageReading, read_page

ROOT = Path(__file__).resolve().parent.parent
ROASTERS_PATH = ROOT / "roasters.yaml"
ROASTERS_SCHEMA_PATH = ROOT / "roasters.schema.yaml"
PRODUCTS_PATH = ROOT / "data" / "products.yaml"
SCHEMA_PATH = ROOT / "data" / "products.schema.yaml"
STATUS_PATH = ROOT / "data" / "scrape_status.yaml"
HISTORY_PATH = ROOT / "data" / "price_history.csv"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
)

# Safety cap so a mis-detected "next" link (e.g. one that loops) can't spin
# forever. Discovery pages are cheap (raw HTML only), so this is
# generous on purpose — a roaster with a genuinely large catalog shouldn't
# have its tail silently truncated (issue #22).
MAX_PAGES = 30

# A page whose extracted text is shorter than this is almost certainly a
# JS-rendered shell rather than real content (used for both listing and
# product pages).
MIN_TEXT_LENGTH = 200

# Link text that commonly marks a "next page" control on Slovak/English shops.
NEXT_LINK_TEXTS = ("next", "ďalšia", "dalsia", "ďalej", "další", "nasledujúca", "»", "›", "→")

# Politeness delay (issue #27) between consecutive fetches to the same
# roaster's domain — these are mostly small shops on shared hosting, and a
# weekly burst of back-to-back requests (listing pagination, roast-type
# hint pages, every product page, one after another) is impolite and risks
# IP-blocking. Cheap insurance now that cross-roaster concurrency (see
# CROSS_ROASTER_CONCURRENCY) means the total wall-clock cost of throttling
# any one roaster's own fetches no longer scales with the whole run.
POLITENESS_DELAY_SECONDS = 1.0

# Listing discovery is a handful of light pages — cheaper on
# the target site, so a shorter delay is acceptable while still being
# polite. 0.3s cuts a 30-page listing from ~46s to ~10s.
DISCOVERY_POLITENESS_DELAY = 0.3

# A listing fetch that timed out or couldn't connect is retried once after
# this pause: several small shops drop a single connection every few runs,
# and one lost request used to cost the roaster its whole run. An HTTP status
# error is an answer, not a glitch — 403/404/503 are never retried.
LISTING_RETRY_DELAY_SECONDS = 10.0
TRANSIENT_FETCH_ERRORS = ("request timed out", "connection failed")

# A roaster whose scrape_status has been non-"ok" for this many consecutive
# runs (see data/scrape_status.yaml, issue #28) is past "one flaky week" and
# into "a human needs to look at this" territory — scrape.yml's escalation
# step opens/comments on a GitHub issue once a roaster crosses this.
CONSECUTIVE_NON_OK_ALERT_THRESHOLD = 3

# One-line human-readable gloss per non-ok roaster-level scrape_status, used
# in both the $GITHUB_STEP_SUMMARY table and the ::warning:: annotations
# (issue #28) — kept next to the status values themselves (see
# discover_product_urls / process_roaster) so the two don't drift apart.
ROASTER_STATUS_NOTES = {
    "failed": "listing page unreachable, or the roaster timed out or crashed — existing data kept, last_seen frozen",
    "needs_js": "looks JS-rendered (or crawl found 0 products) — existing data kept",
    "partial": "pagination didn't finish this run — some entries may be stale",
    "suspect": "clean-looking discovery would drop most known products — kept prior entries, verify manually",
}

# Mass-delisting guard (issue #39): a discovery pass that reports "ok" but
# would drop more than this fraction of a roaster's known-good
# (ok/incomplete) products in ONE run is far more likely a site redesign
# that still parses as a listing (but yields only a few product links) than
# a real catalogue wipeout — roasters delist coffees a handful at a time.
# When tripped, prior entries are preserved exactly like a "partial" run and
# the roaster is reported "suspect" so it warns/escalates instead of
# silently publishing a gutted catalogue. Only ok/incomplete priors count:
# not_a_product entries vanishing en masse is expected whenever the
# discovery filter is tightened (issue #37) and must not trip this.
MASS_DELIST_GUARD_FRACTION = 0.5
# ...and a floor, so a tiny catalogue (2 of 3 coffees genuinely delisted)
# doesn't false-alarm on the fraction alone.
MASS_DELIST_GUARD_MIN_DROPPED = 3

# How many roasters' process_roaster() calls run concurrently in run()
# (issue #27). Different roasters are different domains, so parallelizing
# across them doesn't increase request pressure on any single shop — only
# within-roaster fetches are throttled (POLITENESS_DELAY_SECONDS). Kept
# modest by default: crawl4ai's browser-backed strategy (roasters with
# `scraper: playwright`) is comparatively heavy per concurrent instance.
CROSS_ROASTER_CONCURRENCY = 6

# A roaster still running after this long is reported "failed" and keeps its
# prior entries, so one stuck shop can't use up the job and lose every other
# roaster's data. Even if all ~31 roasters hit it (6 at a time, 150 min), the
# run still ends inside scrape.yml's 180-minute timeout.
ROASTER_TIMEOUT_SECONDS = 25 * 60

# URL path segments that mark a discovered link as site plumbing (cart,
# account, legal, nav) or a listing page (category, brand, blog rubric)
# rather than a product page. Matched as EXACT path segments, not substrings
# (issue #37): the expanded list below contains words like "info" and "chut"
# that appear inside legitimate Slovak product slugs, so substring matching
# would silently drop real coffees — the asymmetry matters, since a false
# positive here hides a product from the map forever while a false negative
# just costs one page read. A cheap first-pass filter, not a
# guarantee: any non-product page that slips through is judged on its own page
# by rules.py. Every segment added for issue #37
# was verified against data/products.yaml to appear only in not_a_product
# entries, never in an ok/incomplete one.
NON_PRODUCT_PATH_SEGMENTS = frozenset(
    {
        # cart / account / order flow
        "kosik",
        "cart",
        "checkout",
        "registracia",
        "prihlasenie",
        "login",
        "zabudnute-heslo",
        "moj-ucet",
        "my-account",
        "account",
        "kontrola-objednavky",
        # legal / policy pages
        "vop",
        "obchodne-podmienky",
        "ochrana-osobnych-udajov",
        "ochrany-osobnych-udajov",
        "ochrana-sukromia",
        "odstupenie-od-zmluvy",
        "reklamacny-poriadok",
        "doprava-a-platba",
        "gdpr",
        "privacy",
        "policies",
        # info / content / blog
        "kontakt",
        "menu",
        "eventy",
        "blog",
        "news",
        "faq",
        "o-nas",
        "about",
        "sluzby",
        "info",
        "content",
        "clanky",
        "rubriky",
        "spolupraca",
        "module",
        # category / brand / filter listings (never a single product page)
        "kategoria",
        "kategorie",
        "kategoria-produktu",
        "kategorie-produktov",
        "znacka",
        "znacka-produktu",
        "collections",
        "chut",
        # wholesale / non-coffee sections
        "b2b",
        "velkoobchod",
        "prislusenstvo",
        "doplnky",
        # platform plumbing: Shoptet's /action/ and /klient/ (which Shoptet's
        # robots.txt disallows, so these must never be fetched as "products"),
        # Upgates' /customer/ + /oauth/, WooCommerce's /page/<n>/, Shopify's
        # /pages/<slug> and /search
        "action",
        "klient",
        "moja-objednavka",
        "customer",
        "oauth",
        "compare",
        "page",
        "pages",
        "search",
    }
)

# Linked documents (a returns-form PDF, an RSS feed) are never product pages.
NON_PAGE_EXTENSIONS = (".pdf", ".xml", ".jpg", ".jpeg", ".png", ".webp")

# prefetch: raw HTML only, no markdown conversion.
FETCH_CONFIG = CrawlerRunConfig(prefetch=True, cache_mode=CacheMode.BYPASS)

# How long a published coffee stays up on its last good facts once its page can
# no longer be read, counted from the last good read. The site's table marks a
# row as stale at the same age.
FLAGGED_GRACE_DAYS = 21

# Wait before trying roasters again that couldn't be reached. They were usually
# throttled (HTTP 429) or timed out early in the run.
SECOND_TRY_DELAY_SECONDS = 60

# GitHub rejects an issue body over 65,536 characters.
MAX_REPORT_CHARS = 60_000


def load_roasters_schema(path=ROASTERS_SCHEMA_PATH):
    return yaml.safe_load(path.read_text())


ROASTERS_SCHEMA = load_roasters_schema()


def load_roasters(path=ROASTERS_PATH):
    """Load and validate roasters.yaml against roasters.schema.yaml.

    roasters.yaml is hand-edited config, not scraped data, so a malformed
    entry (most commonly a new roaster added without metadata.city, which
    would otherwise silently fall into the map's "not on the map yet" list)
    fails the run immediately rather than limping through with bad data.
    """
    roasters = yaml.load(path.read_text(), _UniqueKeyLoader)["roasters"]
    for roaster in roasters:
        jsonschema.validate(roaster, ROASTERS_SCHEMA)
    return roasters


def load_products(path=PRODUCTS_PATH):
    if not path.exists():
        return {}
    data = yaml.safe_load(path.read_text()) or {}
    # PyYAML's implicit resolver parses an unquoted "2026-07-04" scalar back
    # into a datetime.date object, not the str this pipeline stores it as —
    # coerce it back at the load boundary so every caller sees a plain string.
    for entries in data.values():
        for entry in entries:
            last_seen = entry.get("last_seen")
            if isinstance(last_seen, date):
                entry["last_seen"] = last_seen.isoformat()
    return data


def save_products(products, path=PRODUCTS_PATH):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(products, allow_unicode=True, sort_keys=True) or "")


def load_scrape_status(path=STATUS_PATH):
    """Load data/scrape_status.yaml: {roaster slug: {name, status, last_run, consecutive_non_ok}}.

    Issue #28. Same YAML-date round-trip coercion as load_products() — an
    unquoted "2026-07-04" `last_run` scalar parses back as a datetime.date,
    not the str this pipeline stores it as.
    """
    if not path.exists():
        return {}
    data = yaml.safe_load(path.read_text()) or {}
    for record in data.values():
        if not isinstance(record, dict):
            continue
        last_run = record.get("last_run")
        if isinstance(last_run, date):
            record["last_run"] = last_run.isoformat()
    return data


def save_scrape_status(records, path=STATUS_PATH):
    """Write data/scrape_status.yaml. Same dump style as save_products()
    (sorted keys, allow_unicode) for consistency between the two committed
    artifacts."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(records, allow_unicode=True, sort_keys=True) or "")


# data/price_history.csv (issue #41): append-only price time series, one row
# per (date, roaster, url, weight_g, variant, roast_type) observation,
# appended only when that tier's price differs from the last row already recorded for it.
# `variant` disambiguates two tiers that legitimately share a weight (e.g.
# whole bean vs ground) — "" for every tier that doesn't have one, so old
# rows (written before this column existed) resolve to the same "" key via
# `row.get("variant") or ""` below. `roast_type` is filled in only for a URL
# whose entries were split by roast type (see normalize_products) — those
# share url/weight/variant and may be priced differently; "" everywhere else,
# so rows older than this column keep their key too. Chosen over
# reconstructing history from git commits of products.yaml: the CSV is self-contained (survives history
# rewrites, needs no git at read time), append-only (weekly diffs stay tiny
# — a no-change week appends nothing), and directly loadable by pandas/a
# future chart component. Assortment history isn't duplicated here — a
# product's first/last appearance is already derivable from this file's
# first row / products.yaml's presence.
PRICE_HISTORY_COLUMNS = (
    "date", "roaster", "url", "weight_g", "price", "name", "variant", "roast_type", "correction",
)


def load_last_known_prices(path=HISTORY_PATH):
    """Last recorded price per (roaster, url, weight_g, variant, roast_type) key — later rows win.

    Malformed rows (hand-edited file, interrupted write) are skipped rather
    than fatal: worst case a price is re-recorded once, which a later read
    de-duplicates naturally by last-wins.
    """
    if not path.exists():
        return {}
    last = {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            try:
                key = (
                    row["roaster"],
                    row["url"],
                    int(row["weight_g"]),
                    row.get("variant") or "",
                    row.get("roast_type") or "",
                )
                last[key] = float(row["price"])
            except (KeyError, TypeError, ValueError):
                continue
    return last


def build_price_history_rows(products, today, last_known, corrected_urls=frozenset()):
    """Rows to append this run: every ok tier whose price is new or changed.

    Only `ok` entries contribute — an incomplete tier's null price isn't an
    observation, and not_a_product entries have no price at all. Sorted for
    a deterministic file regardless of roaster completion order.

    At most one row per key per run. An entry can carry several tiers with the
    same key but different prices (a unit price misread as a pack price, or
    data older than _deduplicate_packaging); comparing each of them to the
    last recorded price would append a row on every run, forever. If the last
    recorded price is still one of them, nothing changed; otherwise the first
    tier is recorded, which is also the one the site displays.

    A URL in `corrected_urls` was last read by the old AI extraction, so a
    different price is a corrected reading, not a price change. `correction`
    tells the site not to report it as one.
    """
    rows = []
    for slug in sorted(products):
        roast_types_by_url = {}
        for entry in products[slug]:
            roast_types_by_url.setdefault(entry["url"], set()).add(entry.get("roast_type"))

        observations = {}  # key -> (entry name, [price, ...])
        for entry in products[slug]:
            if entry.get("status") != "ok":
                continue
            url = entry["url"]
            is_split = len(roast_types_by_url[url]) > 1
            roast_type = (entry.get("roast_type") or "") if is_split else ""
            for tier in entry.get("packaging", []):
                key = (slug, url, tier["weight_g"], tier.get("variant") or "", roast_type)
                observations.setdefault(key, (entry.get("name", ""), []))[1].append(tier["price"])

        for key, (name, prices) in observations.items():
            # A split URL's older rows were recorded without a roast type.
            last_price = last_known.get(key, last_known.get((*key[:4], "")))
            if last_price in prices:
                continue
            _, url, weight_g, variant, roast_type = key
            rows.append(
                {
                    "date": today,
                    "roaster": slug,
                    "url": url,
                    "weight_g": weight_g,
                    "price": prices[0],
                    "name": name,
                    "variant": variant,
                    "roast_type": roast_type,
                    "correction": "1" if url in corrected_urls else "",
                }
            )
    return rows


def append_price_history(rows, path=HISTORY_PATH):
    """Append observation rows, creating the file with a header if absent."""
    if not rows:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    write_header = not path.exists()
    with open(path, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=PRICE_HISTORY_COLUMNS)
        if write_header:
            writer.writeheader()
        writer.writerows(rows)


def load_schema(path=SCHEMA_PATH):
    return yaml.safe_load(path.read_text())


PRODUCT_SCHEMA = load_schema()


def validate_entry(entry):
    """Validate one products.yaml entry against data/products.schema.yaml.

    A failure here means normalize_product produced a shape the schema
    doesn't allow — a bug in this module, not bad website content — so it
    raises rather than being caught and swallowed.
    """
    jsonschema.validate(entry, PRODUCT_SCHEMA)


def find_next_page_url(html, current_url):
    """Return the absolute URL of the "next" page of a product listing, or None.

    Pure function (no network) so it can be unit-tested offline. Looks, in order,
    for a ``<link rel="next">``, an ``<a rel="next">``, an anchor whose class name
    contains ``next``, or an anchor whose visible text is a known next-page label
    ("Next", "Ďalšia", "»", …). Returns None when nothing plausible is found or
    when the only candidate resolves back to ``current_url`` (guards infinite loops).
    """
    soup = BeautifulSoup(html or "", HTML_PARSER)

    def resolve(href):
        if not href:
            return None
        target = urljoin(current_url, href.strip())
        # Ignore fragment-only or self-referential links.
        if target.split("#")[0] == current_url.split("#")[0]:
            return None
        return target

    # 1. rel="next" on <link> or <a> (most reliable, standards-based).
    for tag in soup.find_all(["link", "a"], rel=True):
        rel = tag.get("rel") or []
        rel = [rel] if isinstance(rel, str) else rel
        if any(r.lower() == "next" for r in rel):
            resolved = resolve(tag.get("href"))
            if resolved:
                return resolved

    # 2. Anchor whose class hints at pagination-next.
    for a in soup.find_all("a", href=True):
        classes = " ".join(a.get("class") or []).lower()
        if "next" in classes and "context" not in classes:
            resolved = resolve(a["href"])
            if resolved:
                return resolved

    # 3. Anchor whose visible text is a known next-page label.
    for a in soup.find_all("a", href=True):
        text = a.get_text(strip=True).lower()
        if text and any(text == t or text.startswith(t) for t in NEXT_LINK_TEXTS):
            resolved = resolve(a["href"])
            if resolved:
                return resolved

    return None


def looks_like_product_link(href):
    """Cheap first-pass filter: does this discovered URL plausibly point at
    a single product page?

    Exact-segment matching against NON_PRODUCT_PATH_SEGMENTS (see its
    comment for why not substrings, issue #37). A bare site root (or its
    /sk, /en, /it language version) is never a product page — 28 homepage
    self-links were cached as not_a_product before this check existed.
    Shopify nests real product pages under a collection (`/collections/<c>/products/<p>`), so "collections" only
    disqualifies a link when no "products" segment follows it.
    """
    path = urlparse(href).path.lower()
    segments = [s for s in path.split("/") if s]
    if not segments or (len(segments) == 1 and len(segments[0]) == 2) or path.endswith(NON_PAGE_EXTENSIONS):
        return False
    blocked = set(segments) & NON_PRODUCT_PATH_SEGMENTS
    if blocked == {"collections"} and "products" in segments:
        return True
    return not blocked


def visible_html_text_length(html):
    """Visible text length of a raw HTML page, ignoring script/style/head noise.

    Used on discovery's raw ``prefetch=True`` HTML  to detect a JS-rendered empty shell — a naive ``get_text()`` over
    unstripped HTML would count inline `<script>` bodies as "content" and miss
    a genuinely empty page.
    """
    # Deliberately hardcoded to "html.parser", not HTML_PARSER/lxml: lxml
    # silently drops text that falls outside a malformed page's <html>...
    # </html> bounds (verified against a real "content past the closing
    # tag" fixture), which would make this undercount a genuinely-rendered
    # page's visible text and misclassify it as a JS-rendered empty shell.
    # html.parser's lenient, forgiving parse is exactly what this check
    # wants here.
    soup = BeautifulSoup(html or "", "html.parser")
    for tag in soup(["script", "style", "head", "noscript", "svg"]):
        tag.decompose()
    return len(soup.get_text(strip=True))


async def _politeness_wait(throttle, delay=None):
    """Sleep `delay` seconds before a same-domain fetch — except the first
    fetch, which has no prior request to be polite about.

    `delay=None` → use POLITENESS_DELAY_SECONDS (default, 1.0s).
    `delay=DISCOVERY_POLITENESS_DELAY` → for listing discovery (0.3s).
    `delay=False` → disable wait entirely (unit-test helpers).
    `throttle=None` → disable wait entirely.
    """
    if throttle is None or delay is False:
        return
    if delay is None:
        delay = POLITENESS_DELAY_SECONDS
    if throttle[0]:
        throttle[0] = False
        return
    await asyncio.sleep(delay)


async def _fetch_product_pages(crawler, urls, throttle):
    """Fetch product pages one at a time. Returns {url: result, or None on error}.

    Not crawl4ai's arun_many(): it returns results in completion order, which
    attached one product's page to another's URL, and it skips `throttle`.
    """
    results = {}
    for url in urls:
        await _politeness_wait(throttle)
        try:
            results[url] = await crawler.arun(url, config=FETCH_CONFIG)
        except Exception:
            results[url] = None
    return results


async def _fetch_listing_page(crawler, url):
    """Fetch one listing page, retrying once on a timeout/connection error.

    Returns the crawl result, or None when the fetch raised.
    """
    for attempt in range(2):
        try:
            result = await crawler.arun(url, config=FETCH_CONFIG)
            error = "" if result and result.success else getattr(result, "error_message", "")
        except Exception as exc:
            result, error = None, str(exc)
        error = str(error or "").lower()
        if attempt or not any(marker in error for marker in TRANSIENT_FETCH_ERRORS):
            break
        await asyncio.sleep(LISTING_RETRY_DELAY_SECONDS)
    return result


async def _crawl_listing_links(crawler, start_url, max_pages=MAX_PAGES, throttle=None):
    """Follow pagination from `start_url`, collecting same-domain product-ish links.

    Shared by discover_product_urls (the roaster's main listing) and
    discover_roast_type_hints (per-category listing pages) — both need the
    same fetch/filter/paginate loop; only what the caller does with a
    fetch failure differs (roaster-level "failed"/"needs_js" status vs. a
    category hint page simply contributing no hints).

    Returns (urls, first_result, pagination_status): `urls` is the set of
    discovered links (empty if the page had none or was unreachable).
    `first_result` is the crawl result for the first page fetched (None if
    unreachable) — callers needing roaster-level status inspect it
    themselves. `pagination_status` is one of:
      - "complete" — pagination ran to its natural end (no further
        next-page link found, or the first page itself failed/was
        unreachable — that's reported via `first_result` instead).
      - "capped" — `max_pages` pages were fetched successfully and the last
        one still linked to a further page: the tail of the catalog beyond
        `max_pages` was never visited this run.
      - "failed_midway" — a fetch on page 2+ raised or came back
        non-success: pagination stopped early because of a transient
        failure, not because it was done. (A page-1 failure is NOT this
        case — that's a total discovery failure, reported via
        `first_result`, and pre-dates any partial progress worth
        preserving.)
    Distinguishing these lets callers (see `discover_product_urls`) tell a
    roaster whose discovery is known-incomplete apart from one that's
    genuinely done, so `process_roaster` doesn't treat every prior product
    not rediscovered this run as delisted (issue #22).
    """
    url = start_url
    seen_pages = set()
    discovered = set()
    first_result = None
    pagination_status = "complete"

    for page_num in range(max_pages):
        if not url or url in seen_pages:
            break
        seen_pages.add(url)
        await _politeness_wait(throttle, delay=DISCOVERY_POLITENESS_DELAY)
        result = await _fetch_listing_page(crawler, url)
        if first_result is None:
            first_result = result
        if not result or not result.success:
            if page_num > 0:
                pagination_status = "failed_midway"
            break

        page_domain = urlparse(str(result.redirected_url or result.url or url)).netloc
        for link in (result.links or {}).get("internal", []):
            href = link.get("href")
            text = link.get("text") or ""
            if not href:
                continue
            # Strip fragment and query string — WooCommerce's filter widgets,
            # sort links, and "add to cart" actions all attach query params
            # to the listing page itself (e.g. "?filter_hmotnost=250-g",
            # "?add-to-cart=1909"), which would otherwise dedup as distinct
            # "discovered" URLs and get needlessly re-fetched/re-classified
            # as not_a_product every single run.
            href = href.split("#")[0].split("?")[0]
            parsed_href = urlparse(href)
            # Explicit scheme check, not just relying on the netloc mismatch
            # below to incidentally reject javascript:/data: URIs — a poisoned
            # page's link (or a future crawl4ai internal-link change) should
            # never let a non-http(s) scheme reach `discovered`, since this
            # URL is stored verbatim in products.yaml and rendered as a
            # clickable link on the site.
            if parsed_href.scheme not in ("http", "https"):
                continue
            if parsed_href.netloc != page_domain:
                continue
            if looks_like_product_link(href) and not _is_non_coffee_url(href) and is_coffee(text):
                discovered.add(href)

        current_url = str(result.redirected_url or result.url or url)
        nxt = find_next_page_url(result.html, current_url)
        if not nxt or nxt in seen_pages:
            break
        url = nxt
    else:
        # The loop ran out of `max_pages` iterations without ever hitting a
        # `break` above — i.e. the very last page fetched successfully AND
        # still pointed to a further, not-yet-seen next page. That next page
        # was never fetched: the cap, not a natural end, is why iteration
        # stopped.
        pagination_status = "capped"

    return discovered, first_result, pagination_status


async def discover_product_urls(crawler, roaster, max_pages=MAX_PAGES, throttle=None):
    """Crawl a roaster's listing (following pagination) and return (urls, status).

    Uses ``prefetch=True`` so this costs one plain HTTP fetch per page — no
    parsing of the products. ``urls`` is None when the listing itself
    couldn't be read; ``status`` mirrors the roaster-level statuses this
    pipeline used before it went per-product ("ok" / "failed" / "needs_js"),
    plus "partial" (issue #22): pagination reached the `max_pages` cap with
    more pages still linked, or a fetch on page 2+ failed mid-run — either
    way, `urls` reflects only what was discovered *before* that point, so a
    caller must not treat every prior product missing from it as delisted.

    `throttle` (issue #27), when passed, is shared with every other fetch
    made for this roaster (see `_politeness_wait`) so pagination pages
    aren't fetched back-to-back with no delay.

    A roaster whose catalogue is split over category pages with no page
    listing everything can add `extra_scrape_urls`; their links are unioned
    with `scrape_url`'s. An unreadable extra listing makes the result
    "partial", since the products only it links to are merely unseen.
    """
    discovered, first_result, pagination_status = await _crawl_listing_links(
        crawler, roaster["scrape_url"], max_pages, throttle
    )
    if first_result is None or not first_result.success:
        return None, "failed"
    if visible_html_text_length(first_result.html) < MIN_TEXT_LENGTH:
        return None, "needs_js"
    name = roaster.get("name", roaster.get("url", "?"))
    if pagination_status == "capped":
        print(
            f"  WARNING: {name}: listing pagination hit MAX_PAGES={max_pages} "
            "with more pages still linked — discovery this run is "
            "incomplete, reporting 'partial'"
        )
        return discovered, "partial"
    if pagination_status == "failed_midway":
        print(
            f"  WARNING: {name}: listing pagination fetch failed partway "
            "through (page 2+) — discovery this run is incomplete, "
            "reporting 'partial'"
        )
        return discovered, "partial"
    status = "ok"
    for extra_url in roaster.get("extra_scrape_urls") or []:
        urls, result, pagination = await _crawl_listing_links(
            crawler, extra_url, max_pages, throttle
        )
        discovered |= urls
        readable = (
            result is not None
            and result.success
            and visible_html_text_length(result.html) >= MIN_TEXT_LENGTH
        )
        if not readable or pagination != "complete":
            print(
                f"  WARNING: {name}: extra listing {extra_url} could not be read "
                "completely — discovery this run is incomplete, reporting 'partial'"
            )
            status = "partial"
    return discovered, status


# PrestaShop product path: /<category>/<id>[-<variant id>]-<slug>.html
PRESTASHOP_PRODUCT_RE = re.compile(r"/(\d+)(?:-\d+)?-([^/]*[a-z][^/]*)\.html$")


def _prestashop_product_key(url):
    """(host, product id, slug) for a PrestaShop product URL, else None."""
    parsed = urlparse(url)
    match = PRESTASHOP_PRODUCT_RE.search(parsed.path.lower())
    return (parsed.netloc, *match.groups()) if match else None


def collapse_prestashop_variants(discovered, existing_entries):
    """Map each PrestaShop product to one URL, preferring the one already stored.

    PrestaShop puts the default variant's id in listing links
    (`17231-19852-<slug>.html`), and that id moves when e.g. the 250 g bag
    sells out. Taken literally, the same coffee under `17231-19853-…` reads as
    one delisting plus one new product: enough of them trip the mass-delist
    guard, and each restarts its price history. Non-PrestaShop URLs pass
    through unchanged.
    """
    known = {}
    for entry in existing_entries:
        key = _prestashop_product_key(entry["url"])
        if key:
            good = entry.get("status") in ("ok", "incomplete")
            known.setdefault(key, {})[entry["url"]] = good

    collapsed = set()
    groups = {}
    for url in discovered:
        key = _prestashop_product_key(url)
        if key:
            groups.setdefault(key, set()).add(url)
        else:
            collapsed.add(url)
    for key, urls in groups.items():
        stored = known.get(key, {})
        good = {url for url, is_good in stored.items() if is_good}
        # Several good entries for one product (stored before this existed):
        # keep whichever are still linked rather than picking a loser here.
        collapsed |= (good & urls) or set(sorted(good or stored or urls)[:1])
    return collapsed


async def discover_roast_type_hints(crawler, roaster, max_pages=MAX_PAGES, throttle=None):
    """Crawl a roaster's optional `roast_type_urls` category pages for roast-type hints.

    Some sites (Shopify collections, Shoptet category pages) only reveal a
    product's roast type through which category page links to it — the
    product's own page never states "Filter" or "Espresso" at all. This is
    a best-effort hint, not authoritative: a fetch failure on one category
    just means no hints from it, not a roaster-level failure. Returns
    {url: roast_type}; last-write-wins on the rare case a product genuinely
    appears under both categories.

    `throttle` (issue #27) is shared with every other fetch made for this
    roaster — see `_politeness_wait`.
    """
    hints = {}
    for roast_type, url in (roaster.get("roast_type_urls") or {}).items():
        urls, _, _ = await _crawl_listing_links(crawler, url, max_pages, throttle)
        for discovered_url in urls:
            hints[discovered_url] = roast_type
    return hints


_NON_COFFEE_URL_PATHS_RAW = (
    "/zaváralo/", "/zaväralo/", "/termoska/", "/kávovar/", "/mlynok/",
    "/príslušenstvo/", "/accessories/", "/gear/",
    "/kávovary/", "/mlynky/",
    "/káviar/", "/kávica/",  # accessories
)
# Normalized copy — compared against diacritic-stripped URL paths
_NON_COFFEE_URL_PATHS_NORM = frozenset(
    strip_diacritics(p.lower()) for p in _NON_COFFEE_URL_PATHS_RAW
)

_NON_COFFEE_URL_SEGMENTS = frozenset(("cajik", "čaj", "caj"))


def _is_non_coffee_url(url: str) -> bool:
    """True if URL path/segments suggest a non-coffee product page.

    This is a cheap pre-filter. Combined with the
    text-based is_coffee() check it catches teas, equipment, accessories
    that may slip past the keyword-based heuristics.

    Uses strip_diacritics() so URLs with Slovak diacritics in any form
    (e.g. /zavÃ¡ralo/ vs /zavÃ¤ralo/) still match.
    """
    from urllib.parse import urlparse
    path_norm = strip_diacritics(urlparse(url).path.lower())
    if any(p in path_norm for p in _NON_COFFEE_URL_PATHS_NORM):
        return True
    # segment-based: check each path component (not substring, to avoid
    # false-positives on slugs like "/ethiopia-cajik/" — unlikely but just
    # in case future roasters use "cajik" in a product slug).
    for segment in path_norm.strip("/").split("/"):
        if segment in _NON_COFFEE_URL_SEGMENTS:
            return True
    return False


def purge_non_coffee(entries):
    """Turn stored products whose name fails is_coffee() into one not_a_product per URL."""
    kept, purged = [], set()
    for e in entries:
        if e.get("status") not in ("ok", "incomplete") or is_coffee(e.get("name")):
            kept.append(e)
        elif e["url"] not in purged:
            purged.add(e["url"])
            kept.append(
                {
                    "url": e["url"],
                    "status": "not_a_product",
                    "last_seen": e["last_seen"],
                }
            )
    return kept


async def _gather_or_cancel(coros):
    """asyncio.gather, but the first exception also cancels the siblings.

    Plain gather leaves them running, so an aborted run would keep using
    crawlers that are already being closed.
    """
    tasks = [asyncio.ensure_future(c) for c in coros]
    try:
        return await asyncio.gather(*tasks)
    except BaseException:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        raise


def merge_reading(url, priors, reading, today):
    """What to store for one page: this run's reading, or the last good entry for a while."""
    if reading.outcome == COFFEE and reading.entries and not reading.gaps:
        return reading.entries
    not_coffee_by_name = bool(reading.name) and not is_coffee(reading.name)
    good = [p for p in priors if p.get("status") == "ok"]
    oldest_kept = (date.fromisoformat(today) - timedelta(days=FLAGGED_GRACE_DAYS)).isoformat()
    if good and not not_coffee_by_name and min(p["last_seen"] for p in good) >= oldest_kept:
        return [dict(p, flagged=reading.gaps or ["product_page"]) for p in good]
    if reading.outcome == COFFEE and reading.entries:
        return reading.entries
    entry = {"url": url, "last_seen": today}
    # A known coffee whose page stops looking like a product stays flagged, not silently gone.
    was_coffee = not not_coffee_by_name and (good or any("product_page" in p.get("missing_fields", []) for p in priors))
    if reading.outcome == UNCLEAR or was_coffee:
        gaps = reading.gaps or ["product_page"]
        return [dict(entry, status="unclear", name=reading.name, missing_fields=gaps)]
    return [dict(entry, status="not_a_product")]


async def process_roaster(crawler, roaster, existing_entries, today, max_pages=MAX_PAGES):
    """Read one roaster's current catalogue. Returns (its products.yaml entries, status).

    Every fetch for a roaster shares one politeness `throttle` (issue #27): its
    pages are all on one shop's domain.
    """
    # Before any return path: stored non-coffee must go even if this run fails.
    existing_entries = purge_non_coffee(existing_entries)
    # A URL can hold two entries, one per roast type.
    existing_by_url = {}
    for e in existing_entries:
        existing_by_url.setdefault(e["url"], []).append(e)

    throttle = [True]
    discovered, status = await discover_product_urls(crawler, roaster, max_pages, throttle)
    if status in ("failed", "needs_js"):
        return existing_entries, status
    if status == "ok" and not discovered and existing_entries:
        # Finding nothing is more likely a broken link filter or a restructured
        # page than an empty shop: keep the old data.
        return existing_entries, "needs_js"
    if discovered:
        discovered = collapse_prestashop_variants(discovered, existing_entries)
    roast_type_hints = await discover_roast_type_hints(crawler, roaster, max_pages, throttle)

    kept = []
    pages = await _fetch_product_pages(crawler, discovered, throttle)
    for url in discovered:
        result, priors = pages.get(url), existing_by_url.get(url, [])
        if not result or not result.success or visible_html_text_length(result.html) < MIN_TEXT_LENGTH:
            kept.extend(priors)
            continue
        try:
            reading = read_page(result.html, url, today, roast_type_hints.get(url), roaster.get("selectors"))
            for entry in reading.entries:
                validate_entry(entry)
        except Exception as exc:
            # A page our rules can't handle costs that one coffee, not the roaster's whole run.
            print(f"  WARNING: could not read {url}: {exc.__class__.__name__}: {str(exc)[:200]}")
            reading = PageReading(UNCLEAR, gaps=["error"], name=next((p.get("name") for p in priors), None))
        entries = merge_reading(url, priors, reading, today)
        for entry in entries:
            if entry["status"] in ("unclear", "not_a_product"):
                validate_entry(entry)
        kept.extend(entries)

    if status == "partial":
        # Discovery didn't finish, so a product it didn't find may still be on
        # sale: carry it over untouched (issue #22).
        for url, priors in existing_by_url.items():
            if url not in discovered:
                kept.extend(priors)

    if status == "ok":
        # Mass-delisting guard (issue #39): if a clean-looking discovery would drop
        # most known-good products at once, suspect a site redesign, keep them and
        # report "suspect". `accept_delist_before` accepts a verified real change.
        discovered_urls = set(discovered)
        prior_good = [e for e in existing_entries if e.get("status") in ("ok", "incomplete")]
        dropped_good = [e for e in prior_good if e["url"] not in discovered_urls]
        accept_before = roaster.get("accept_delist_before")
        if accept_before:
            dropped_good = [e for e in dropped_good if e["last_seen"] >= accept_before]
        if (
            len(dropped_good) >= MASS_DELIST_GUARD_MIN_DROPPED
            and len(dropped_good) > MASS_DELIST_GUARD_FRACTION * len(prior_good)
        ):
            print(
                f"  WARNING: {roaster['name']}: clean-looking discovery would drop "
                f"{len(dropped_good)} of {len(prior_good)} known products in one run — "
                "preserving prior entries and reporting 'suspect' (issue #39)"
            )
            for url, priors in existing_by_url.items():
                if url not in discovered_urls:
                    kept.extend(priors)
            status = "suspect"

    return kept, status


def flagged_gaps(entry):
    """What the rules couldn't read for this entry; empty when nothing is flagged."""
    if entry.get("flagged"):
        return entry["flagged"]
    return entry.get("missing_fields", []) if entry.get("status") in ("incomplete", "unclear") else []


GAP_LABELS = {
    "origin": "origin", "roast_type": "roast type", "weight_g": "weight", "price": "price",
    "is_coffee": "whether it is coffee", "implausible_price": "a believable price per 100 g", "product_page": "a product on the page", "error": "anything (the rules crashed)",
}


def build_flagged_report(products, roasters, known_urls=frozenset()):
    """Markdown list of every page the rules couldn't fully read, or "" when there is none.

    Becomes one GitHub issue per run (scrape.yml). `known_urls` were flagged before this run.
    """
    new_lines, sections, total = [], [], 0
    for roaster in sorted(roasters, key=lambda r: r["name"].lower()):
        lines = {}
        for entry in products.get(roaster["slug"], []):
            gaps = flagged_gaps(entry)
            if not gaps or entry["url"] in lines:
                continue
            # Code formatting keeps a shop's text from mentioning GitHub users or breaking the list.
            name = " ".join((entry.get("name") or entry["url"]).replace("`", "'").split())
            until = ""
            if entry.get("status") == "ok":
                last_day = date.fromisoformat(entry["last_seen"]) + timedelta(days=FLAGGED_GRACE_DAYS)
                until = f" (still on the site until {last_day.isoformat()})"
            missing = ", ".join(GAP_LABELS.get(g, g) for g in gaps)
            lines[entry["url"]] = f"- [`{name}`]({entry['url']}): {missing}{until}"
        if lines:
            total += len(lines)
            new = sorted(line for url, line in lines.items() if url not in known_urls)
            known = sorted(line for url, line in lines.items() if url in known_urls)
            new_lines += [f"### {roaster['name']}\n\n" + "\n".join(new)] if new else []
            if known:
                summary = f"<summary>{roaster['name']} ({len(known)})</summary>"
                sections.append(f"<details>{summary}\n\n" + "\n".join(known) + "\n\n</details>")
    if not total:
        return ""
    body = (
        f"{total} pages where the extraction rules could not find every fact. Each line says what is missing.\n\n"
        "To fix one, follow `docs/improving-extraction-rules.md`. If the page really doesn't state the fact, "
        "leave it: the coffee stays off the site. The next run replaces this issue.\n\n"
        "## New since the last run\n\n" + ("\n\n".join(new_lines) or "Nothing new.")
        + ("\n\n## Flagged before\n\n" + "\n\n".join(sections) if sections else "")
    )
    if len(body) > MAX_REPORT_CHARS:
        body = body[:MAX_REPORT_CHARS].rsplit("\n", 1)[0] + "\n\nThe list is cut here because it is too long for one issue."
    return body + "\n"


def build_scrape_status_records(statuses_by_slug, today, previous=None, products_by_slug=None):
    """Merge this run's per-roaster statuses into the persisted health record.

    Issue #28. `statuses_by_slug` is {slug: {"name": ..., "status": ...}}
    for roasters actually processed THIS run — a roaster skipped this run
    (e.g. `--only`) keeps whatever record `previous` already has for it
    untouched, since consecutive-run tracking has nothing new to say about
    a roaster that wasn't run at all.

    `consecutive_non_ok` increments on any non-"ok" status (failed,
    needs_js, partial all count — every one of them means "the site wasn't
    cleanly readable this run") and resets to 0 the moment a roaster comes
    back "ok".

    `products_by_slug` is {slug: list of product entries} for the same
    roasters — used to include product count and URLs in the status record.
    """
    previous = previous or {}
    records = {slug: dict(record) for slug, record in previous.items()}
    for slug, info in statuses_by_slug.items():
        status = info["status"]
        prior = previous.get(slug) or {}
        prior_streak = prior.get("consecutive_non_ok", 0) if isinstance(prior, dict) else 0
        consecutive_non_ok = 0 if status == "ok" else prior_streak + 1

        # Include product count and URLs in the status record
        product_entries = products_by_slug.get(slug, []) if products_by_slug else []
        product_count = len(product_entries)
        product_urls = [p["url"] for p in product_entries if p.get("url")]

        # For failed/needs_js/partial status, preserve prior product URLs if no new data
        if status in ("failed", "needs_js", "partial") and slug in previous:
            prior_urls = previous[slug].get("product_urls", [])
            if prior_urls:
                product_urls = prior_urls
            # Also preserve the previous product count for failed roasters
            prior_count = previous[slug].get("product_count", 0)
            if prior_count > 0:
                product_count = prior_count

        records[slug] = {
            "name": info.get("name", slug),
            "status": status,
            "last_run": today,
            "consecutive_non_ok": consecutive_non_ok,
            "product_count": product_count,
            "product_urls": product_urls,
        }
    return records


def write_github_step_summary(statuses_by_slug, summary_path=None, records=None):
    """Append a roaster-health Markdown table to $GITHUB_STEP_SUMMARY.

    Issue #28, suggested fix 1. `summary_path` defaults to reading the
    GITHUB_STEP_SUMMARY env var — only set inside a GitHub Actions job step,
    so running this locally (or from a test that doesn't pass a path) is a
    silent no-op, not an error.

    `records` is the full scrape_status.yaml data (keyed by slug) and is used
    to include product count and URLs in the summary.
    """
    if summary_path is None:
        summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary_path:
        return
    lines = ["## Scrape run health", "", "| Roaster | Status | Products | Note |", "| --- | --- | --- | --- |"]
    for slug in sorted(statuses_by_slug, key=lambda s: statuses_by_slug[s]["name"].lower()):
        info = statuses_by_slug[slug]
        status = info["status"]
        note = ROASTER_STATUS_NOTES.get(status, "") if status != "ok" else ""
        # Get product count from records if available
        product_count = 0
        if records and slug in records:
            product_count = records[slug].get("product_count", 0)
        lines.append(f"| {info['name']} | {status} | {product_count} | {note} |")
    with open(summary_path, "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    # Add product URLs section
    lines = ["", "## Product URLs by Roaster", ""]
    for slug in sorted(statuses_by_slug, key=lambda s: statuses_by_slug[s]["name"].lower()):
        if records and slug in records:
            record = records[slug]
            name = record.get("name", slug)
            product_urls = record.get("product_urls", [])
            if product_urls:
                lines.append(f"### {name}")
                for url in product_urls:
                    lines.append(f"- {url}")
                lines.append("")
    with open(summary_path, "a", encoding="utf-8") as f:
        f.write("\n".join(lines))


def emit_warning_annotations(statuses_by_slug):
    """Print a GitHub Actions ``::warning::`` line per non-"ok" roaster.

    Issue #28, suggested fix 1. Workflow-command syntax per GitHub's docs:
    a line of the exact form ``::warning::<message>`` printed to stdout is
    picked up by the Actions runner and surfaced on the run's summary page
    and in the checks UI — plain stdout noise everywhere else (local runs,
    pytest), so this is safe to always call.
    """
    for slug in sorted(statuses_by_slug, key=lambda s: statuses_by_slug[s]["name"].lower()):
        info = statuses_by_slug[slug]
        if info["status"] != "ok":
            print(f"::warning::Roaster '{info['name']}' has status '{info['status']}'")


def escalate_repeated_failures(records, threshold=CONSECUTIVE_NON_OK_ALERT_THRESHOLD):
    """Print a distinct ``::error::`` annotation for any roaster stuck non-ok.

    Issue #28, suggested fix 3. `records` is the FULL merged
    data/scrape_status.yaml content (see build_scrape_status_records), not
    just this run's statuses — a roaster's streak can cross `threshold` even
    in a run where it wasn't reprocessed at all (e.g. `--only`), so every
    persisted record is checked, not only ones touched this run.

    Deliberately just an annotation, not a GitHub API call: actually
    opening/commenting on an issue needs a GITHUB_TOKEN and gh/API calls,
    which belongs in scrape.yml (workflow level) reading this function's
    output/data/scrape_status.yaml, not inside the scraper itself.
    """
    for slug in sorted(records, key=lambda s: str(records[s].get("name", s)).lower()):
        record = records[slug]
        if not isinstance(record, dict):
            continue
        streak = record.get("consecutive_non_ok", 0)
        if streak >= threshold:
            name = record.get("name", slug)
            status = record.get("status", "?")
            product_count = record.get("product_count", 0)
            print(
                f"::error::Roaster '{name}' has been non-ok for {streak} "
                f"consecutive runs (current status: '{status}', {product_count} products) — needs "
                "attention (scraper: playwright? dead scrape_url? delisted?)"
            )


async def run(
    only=None,
    roasters_path=ROASTERS_PATH,
    products_path=PRODUCTS_PATH,
    status_path=STATUS_PATH,
    history_path=HISTORY_PATH,
    flagged_path=None,
):
    all_roasters = load_roasters(roasters_path)
    roasters = all_roasters
    if only:
        roasters = [r for r in roasters if only.lower() in r["name"].lower()]

    products = load_products(products_path)
    today = date.today().isoformat()
    stored = [e for entries in products.values() for e in entries]
    known_flagged = {e["url"] for e in stored if flagged_gaps(e)}
    # shortcut: only the old AI extraction wrote `page_hash`; drop this and the
    # `correction` flag once no entry in products.yaml has that key any more.
    read_by_ai = {e["url"] for e in stored if "page_hash" in e}
    statuses = {}
    # Slug-keyed twin of `statuses` (issue #28) — `statuses` stays
    # name-keyed for the existing stdout summary/tests, but
    # data/scrape_status.yaml is keyed on slug (products.yaml's stable
    # key, see CLAUDE.md) so it survives a roaster being renamed.
    statuses_by_slug = {}
    # Wall-clock seconds each roaster spent actually being processed
    # (semaphore wait excluded — that's contention, not the roaster's own
    # cost), so a run creeping toward scrape.yml's job timeout shows WHICH
    # roasters to look at (issue #38).
    durations = {}

    http_strategy = AsyncHTTPCrawlerStrategy(
        browser_config=HTTPCrawlerConfig(headers={"User-Agent": USER_AGENT})
    )

    # One Playwright crawler per roaster that needs browser-based crawling
    # (issue #27 safety: concurrent arun() on the same Playwright crawler
    # causes navigation state cross-contamination between roasters).
    crawlers_by_slug: dict[str, AsyncWebCrawler] = {}
    crawler_http: AsyncWebCrawler | None = None

    async with AsyncExitStack() as stack:
        crawler_http = await stack.enter_async_context(
            AsyncWebCrawler(crawler_strategy=http_strategy)
        )
        for roaster in roasters:
            if roaster.get("scraper") == "playwright":
                crawlers_by_slug[roaster["slug"]] = await stack.enter_async_context(
                    AsyncWebCrawler(config=BrowserConfig(headless=True, user_agent=USER_AGENT))
                )

        # Cross-roaster concurrency (issue #27): different roasters are
        # different domains, so running several at once doesn't add
        # request pressure to any single shop — only the semaphore caps
        # how many run at the same time, per CROSS_ROASTER_CONCURRENCY.
        # Politeness (DISCOVERY_POLITENESS_DELAY for listing,
        # POLITENESS_DELAY_SECONDS for product fetches) still applies.
        run_semaphore = asyncio.Semaphore(CROSS_ROASTER_CONCURRENCY)
        # products/statuses are plain dicts mutated from every concurrent
        # roaster task below, and save_products() dumps the WHOLE products
        # dict to disk on every roaster's completion (issue #23's
        # checkpointing). save_products() does synchronous file I/O with
        # no `await` in the middle, so under asyncio's single-threaded
        # cooperative scheduling two checkpoint writes can never literally
        # interleave — but this lock is cheap, and is a deliberate second
        # line of defense against exactly that, rather than relying solely
        # on save_products() staying synchronous forever.
        checkpoint_lock = asyncio.Lock()

        async def process_one(roaster):
            slug = roaster["slug"]
            crawler = crawlers_by_slug.get(slug) or crawler_http
            async with run_semaphore:
                started = time.monotonic()
                try:
                    async with asyncio.timeout(ROASTER_TIMEOUT_SECONDS):
                        entries, status = await process_roaster(
                            crawler, roaster, products.get(slug, []), today
                        )
                except Exception as exc:
                    # One roaster's page structure blowing up (an unexpected
                    # crawl4ai exception, a bug tripped by that roaster's
                    # specific markup, ...) shouldn't abort every roaster —
                    # degrade to a "failed" status for this roaster only and
                    # keep its prior entries untouched, same as a listing
                    # fetch failure (issue #23). KeyboardInterrupt/SystemExit
                    # are deliberately not caught here (they're not Exception
                    # subclasses), so Ctrl-C / an intentional exit still
                    # works. Caught here, inside this roaster's own task,
                    # rather than left to propagate to asyncio.gather below —
                    # so one roaster's failure can never cancel or otherwise
                    # disturb any other roaster's in-flight work.
                    print(f"  ERROR: {roaster['name']}: unexpected exception — {exc!r}")
                    entries, status = products.get(slug, []), "failed"
                finally:
                    duration = time.monotonic() - started
            # Checkpoint as soon as THIS roaster completes — not all at once
            # at the end — so a crash later in the run only loses later
            # roasters' not-yet-integrated work (issue #23). Under
            # concurrency, roasters now finish in whatever order their
            # crawls actually complete, not list order — each completion
            # still gets its own checkpoint save.
            async with checkpoint_lock:
                products[slug] = entries
                statuses[roaster["name"]] = status
                statuses_by_slug[slug] = {"name": roaster["name"], "status": status}
                durations[roaster["name"]] = duration
                save_products(products, products_path)

        await _gather_or_cancel(process_one(roaster) for roaster in roasters)
        unreached = [r for r in roasters if statuses[r["name"]] == "failed"]
        if unreached:
            print(f"second try: {', '.join(r['name'] for r in unreached)}")
            await asyncio.sleep(SECOND_TRY_DELAY_SECONDS)
            await _gather_or_cancel(process_one(roaster) for roaster in unreached)

    # Build products_by_slug for product count/URLs in scrape_status
    products_by_slug = {slug: entries for slug, entries in products.items() if entries}
    previous_status_records = load_scrape_status(status_path)
    status_records = build_scrape_status_records(statuses_by_slug, today, previous_status_records, products_by_slug)
    save_scrape_status(status_records, status_path)

    print("scrape_status:")
    # Sorted for readable, deterministic output — completion order (and so
    # dict insertion order) is no longer list order once roasters run
    # concurrently, but that has no bearing on correctness, only on how
    # this summary reads.
    for name in sorted(statuses):
        slug = next((s for s, info in statuses_by_slug.items() if info["name"] == name), name)
        product_count = 0
        if slug in status_records:
            product_count = status_records[slug].get("product_count", 0)
        print(f"  {name}: {statuses[name]} ({durations.get(name, 0.0):.0f}s, {product_count} products)")

    # Issue #28: the stdout summary above is invisible unless someone opens
    # the Actions log — surface non-ok roasters where they're actually
    # seen (the run's summary page, ::warning:: annotations in the checks
    # UI), persist a run-over-run health record, and escalate a roaster
    # that's been stuck non-ok for CONSECUTIVE_NON_OK_ALERT_THRESHOLD+ runs.
    emit_warning_annotations(statuses_by_slug)
    write_github_step_summary(statuses_by_slug, None, status_records)
    escalate_repeated_failures(status_records)

    # Price time series (issue #41): appended after every roaster has
    # checkpointed, against the FULL products dict — a roaster skipped this
    # run (--only) simply contributes no new observations, since its prices
    # match what the history already recorded.
    history_rows = build_price_history_rows(products, today, load_last_known_prices(history_path), read_by_ai)
    append_price_history(history_rows, history_path)
    if history_rows:
        print(f"price_history: appended {len(history_rows)} observation(s)")

    if flagged_path:
        # The full config, not just this run's --only selection: the issue replaces the previous one.
        flagged_path.write_text(build_flagged_report(products, all_roasters, known_flagged), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="limit the run to roasters whose name contains this substring")
    parser.add_argument("--data-dir", type=Path, help="read and write a copy of data/ here instead, for a trial run")
    parser.add_argument("--flagged-report", type=Path, help="write the list of flagged pages here (empty when there are none)")
    args = parser.parse_args()
    paths = {}
    if args.data_dir:
        args.data_dir.mkdir(parents=True, exist_ok=True)
        for key, path in (("products_path", PRODUCTS_PATH), ("status_path", STATUS_PATH), ("history_path", HISTORY_PATH)):
            paths[key] = args.data_dir / path.name
            if not paths[key].exists():
                shutil.copy(path, paths[key])
    asyncio.run(run(only=args.only, flagged_path=args.flagged_report, **paths))


if __name__ == "__main__":
    main()