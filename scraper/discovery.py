"""Find a roaster's product URLs and fetch its pages, politely.

Which links could be a product is decided here; what a page says is read by
rules.py, and what to keep is decided by scrape.py.
"""

import asyncio
import json
import re
from dataclasses import dataclass
from typing import NamedTuple
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
from crawl4ai import CacheMode, CrawlerRunConfig

from normalize import CLICKED_SIZES_ID, HTML_PARSER, is_coffee, strip_diacritics

# Says who we are, so a shop can recognise, allow or block us. "Mozilla/5.0
# (compatible; ...)" is the usual form for crawlers.
USER_AGENT = "Mozilla/5.0 (compatible; SlovakCoffeeMap/1.0; +https://slovakcoffeemap.info/)"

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
# daily burst of back-to-back requests (listing pagination, roast-type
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
# error is an answer, not a glitch — 403/404/503 are never retried. 429 is, below.
LISTING_RETRY_DELAY_SECONDS = 10.0
TRANSIENT_FETCH_ERRORS = ("request timed out", "connection failed")

# "Too many requests" (HTTP 429, issue #222): wait, then go slower. After this many
# waits the shop isn't asked again in this try.
# shortcut: crawl4ai hides the Retry-After header; 60 s is what Shopify, the only
# platform seen refusing this way, asks for. Read the header once crawl4ai passes it on.
REFUSAL_WAIT_SECONDS = 60.0
MAX_REFUSAL_WAITS = 3
PACE_AFTER_REFUSAL_SECONDS = 2.0


@dataclass
class Throttle:
    """The pace of one roaster's fetches, shared by all of them."""

    pace: float = 0  # the least seconds between requests: robots.txt, or slower after a refusal
    first: bool = True  # nothing fetched yet, so nothing to wait for
    waits: int = 0
    refused: bool = False  # still refusing after MAX_REFUSAL_WAITS: ask for nothing more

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
        "ucet",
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

# Clicks every size and notes the weight and price the page then shows, for normalize.extract_clicked_sizes().
# shortcut: the page must update at once, wait after each click when a shop fetches the price first.
CLICK_SIZES_JS = """
const css = %s;
const text = (selector) => document.querySelector(selector)?.textContent ?? "";
const sizes = [...document.querySelectorAll(css.sizes)].map((button) => {
  button.click();
  return { weight: text(css.weight), price: text(css.price) };
});
const note = document.createElement("script");
note.type = "application/json";
note.id = "%s";
note.textContent = JSON.stringify(sizes);
document.body.append(note);
"""


def product_page_config(roaster):
    """How to fetch the roaster's product pages: with `selectors.sizes`, every size is clicked."""
    selectors = roaster.get("selectors") or {}
    if "sizes" not in selectors:
        return FETCH_CONFIG
    return FETCH_CONFIG.clone(js_code=CLICK_SIZES_JS % (json.dumps(selectors), CLICKED_SIZES_ID))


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
    `throttle.pace` is a slower pace the shop asked for.
    """
    if throttle is None or delay is False:
        return
    if delay is None:
        delay = POLITENESS_DELAY_SECONDS
    if throttle.first:
        throttle.first = False
        return
    await asyncio.sleep(max(delay, throttle.pace))


async def _fetch(crawler, url, throttle, config=FETCH_CONFIG):
    """Fetch one page, waiting when the shop says "too many requests".

    Returns (crawl result or None, error text in lowercase).
    """
    while True:
        if throttle and throttle.refused:
            return None, ""
        try:
            result = await crawler.arun(url, config=config)
            error = "" if result and result.success else getattr(result, "error_message", "")
        except Exception as exc:
            result, error = None, str(exc)
        error = str(error or "").lower()
        if throttle is None or "http 429" not in error:
            return result, error
        if throttle.waits == MAX_REFUSAL_WAITS:
            throttle.refused = True
            return result, error
        throttle.waits += 1
        throttle.pace = max(throttle.pace, PACE_AFTER_REFUSAL_SECONDS)
        await asyncio.sleep(REFUSAL_WAIT_SECONDS)


async def _fetch_product_pages(crawler, urls, throttle, config=FETCH_CONFIG):
    """Fetch product pages one at a time. Returns {url: result, or None on error}.

    Not crawl4ai's arun_many(): it returns results in completion order, which
    attached one product's page to another's URL, and it skips `throttle`.
    """
    results = {}
    for url in urls:
        if not (throttle and throttle.refused):
            await _politeness_wait(throttle)
        results[url], _ = await _fetch(crawler, url, throttle, config)
    return results


async def _fetch_listing_page(crawler, url, throttle=None):
    """Fetch one listing page, retrying once on a timeout/connection error.

    Returns the crawl result, or None when the fetch raised.
    """
    for attempt in range(2):
        result, error = await _fetch(crawler, url, throttle)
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
        result = await _fetch_listing_page(crawler, url, throttle)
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
    # Some shops' listings carry a product's markup and price: never read one as a coffee.
    listings = {roaster["scrape_url"], *(roaster.get("extra_scrape_urls") or []), *(roaster.get("roast_type_urls") or {}).values()}
    listings |= {url.rstrip("/") for url in listings} | {url.rstrip("/") + "/" for url in listings}
    discovered -= listings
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
    return discovered - listings, status


# PrestaShop product path: /<category>/<id>[-<variant id>]-<slug>.html
PRESTASHOP_PRODUCT_RE = re.compile(r"/(\d+)(-\d+)?-([^/]*[a-z][^/]*)\.html$")


def _prestashop_product_key(url):
    """(host, product id, slug) for a PrestaShop product URL, else None."""
    parsed = urlparse(url)
    match = PRESTASHOP_PRODUCT_RE.search(parsed.path.lower())
    return (parsed.netloc, match[1], match[3]) if match else None


def _has_variant_id(url):
    match = PRESTASHOP_PRODUCT_RE.search(urlparse(url).path.lower())
    return bool(match and match[2])


def collapse_prestashop_variants(discovered, existing_entries):
    """Map each PrestaShop product to one URL, preferring the one already stored.

    PrestaShop puts the default variant's id in listing links
    (`17231-19852-<slug>.html`), and that id moves when e.g. the 250 g bag
    sells out. Taken literally, the same coffee under `17231-19853-…` reads as
    one delisting plus one new product: enough of them trip the mass-delist
    guard, and each restarts its price history. Non-PrestaShop URLs pass
    through unchanged.

    A shop where no link has a variant id any more was rebuilt: its stored URLs with one are dead.
    """
    uses_variant_ids = any(map(_has_variant_id, discovered))
    known = {}
    for entry in existing_entries:
        key = _prestashop_product_key(entry["url"])
        if key and (uses_variant_ids or not _has_variant_id(entry["url"])):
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


def stored_slashes(urls, existing_entries):
    """The URLs, each as the stored coffee has it when they differ only in the slash at the end.

    A shop that starts or stops ending its links with "/" would otherwise look like
    it dropped every coffee and added as many new ones.
    """
    good = {e["url"] for e in existing_entries if e.get("status") in ("ok", "incomplete")}
    by_path = {url.rstrip("/"): url for url in good}
    return {url if url in good else by_path.get(url.rstrip("/"), url) for url in urls}


class ListedUnder(NamedTuple):
    """Where the shop's `roast_type_urls` listings show a coffee."""

    # Of several listings, the last one read.
    roast_type: str
    # In this listing and not in the other, with the espresso and the filter listing both read to the end.
    only: bool = False


async def discover_roast_type_hints(crawler, roaster, max_pages=MAX_PAGES, throttle=None):
    """Crawl a roaster's optional `roast_type_urls` category pages for roast-type hints.

    Some sites (Shopify collections, Shoptet category pages) only reveal a
    product's roast type through which category page links to it — the
    product's own page never states "Filter" or "Espresso" at all. This is
    a best-effort hint, not authoritative: a fetch failure on one category
    just means no hints from it, not a roaster-level failure. Returns
    {url: ListedUnder}, with every link both with and without a slash at the
    end, because the stored coffee may have the other one (`stored_slashes()`).

    `throttle` (issue #27) is shared with every other fetch made for this
    roaster — see `_politeness_wait`.
    """
    listed, read = {}, set()
    for roast_type, url in (roaster.get("roast_type_urls") or {}).items():
        urls, first_page, status = await _crawl_listing_links(crawler, url, max_pages, throttle)
        if urls and first_page.success and status == "complete":
            read.add(roast_type)
        for discovered_url in urls:
            listed.setdefault(discovered_url, []).append(roast_type)
    both_read = {"espresso", "filter"} <= read
    hints = {url: ListedUnder(roasts[-1], both_read and len(roasts) == 1) for url, roasts in listed.items()}
    other_slash = {url[:-1] if url.endswith("/") else f"{url}/": hint for url, hint in hints.items()}
    return other_slash | hints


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
