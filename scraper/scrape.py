import argparse
import asyncio
import shutil
import sys
import time
from contextlib import AsyncExitStack
from datetime import date, timedelta
from pathlib import Path

from crawl4ai import AsyncWebCrawler, BrowserConfig
from crawl4ai.async_configs import HTTPCrawlerConfig
from crawl4ai.async_crawler_strategy import AsyncHTTPCrawlerStrategy

from discovery import (
    MAX_PAGES,
    MIN_TEXT_LENGTH,
    USER_AGENT,
    Throttle,
    _fetch_product_pages,
    collapse_prestashop_variants,
    discover_product_urls,
    discover_roast_type_hints,
    product_page_config,
    stored_slashes,
    visible_html_text_length,
)
from normalize import is_coffee
from reporting import (
    FLAGGED_GRACE_DAYS,
    build_flagged_report,
    build_scrape_status_records,
    emit_warning_annotations,
    escalate_repeated_failures,
    flagged_gaps,
    list_entries,
    write_entries_summary,
    write_github_step_summary,
)
from rules import COFFEE, UNCLEAR, PageReading, read_page
from storage import (
    HISTORY_PATH,
    PRODUCTS_PATH,
    ROASTERS_PATH,
    STATUS_PATH,
    append_price_history,
    build_price_history_rows,
    load_last_known_prices,
    load_checked_pages,
    load_products,
    load_roasters,
    load_scrape_status,
    save_products,
    save_scrape_status,
    validate_entry,
)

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

# A roaster whose listing was read, but more than this share of its product pages
# wasn't, is "partial" instead of "ok" (issue #222): a shop that refused 11 of 12
# pages used to look healthy.
UNREAD_PAGES_FRACTION = 0.5

# How many roasters' process_roaster() calls run concurrently in run()
# (issue #27). Different roasters are different domains, so parallelizing
# across them doesn't increase request pressure on any single shop — only
# within-roaster fetches are throttled (POLITENESS_DELAY_SECONDS). Kept
# modest by default: crawl4ai's browser-backed strategy (roasters with
# `scraper: playwright`) is comparatively heavy per concurrent instance.
CROSS_ROASTER_CONCURRENCY = 8

# A roaster still running after this long is reported "failed" and keeps its
# prior entries, so one stuck shop can't use up the job and lose every other
# roaster's data. test_scrape.py checks that scrape.yml's time limit has room for
# every roaster to use all of it. The second try isn't counted in: only roasters
# that failed sooner get one, and it adds at most this long for every
# CROSS_ROASTER_CONCURRENCY of them.
ROASTER_TIMEOUT_SECONDS = 15 * 60

# After this many days without reading a roaster, a coffee we find there for the first
# time may have been on sale for a while, so it isn't reported as new.
UNREAD_ROASTER_DAYS = 7

# Wait before trying roasters again that couldn't be reached. They were usually
# throttled (HTTP 429) or timed out early in the run.
SECOND_TRY_DELAY_SECONDS = 60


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


def publish_without_roast(entry):
    """A coffee missing nothing but its roast type goes on the site without one (issue #373)."""
    return dict(entry, status="ok") if entry.get("missing_fields") == ["roast_type"] else entry


def merge_reading(url, priors, reading, today):
    """What to store for one page: this run's reading, or the last good entry for a while."""
    entries = [publish_without_roast(e) for e in reading.entries if reading.outcome == COFFEE]
    good = [p for p in priors if p.get("status") == "ok"]
    had_roast = any(p.get("roast_type") for p in good)
    if entries and (not reading.gaps or (reading.gaps == ["roast_type"] and not had_roast)):
        return entries
    not_coffee_by_name = bool(reading.name) and not is_coffee(reading.name)
    oldest_kept = (date.fromisoformat(today) - timedelta(days=FLAGGED_GRACE_DAYS)).isoformat()
    if good and not not_coffee_by_name and min(p["last_seen"] for p in good) >= oldest_kept:
        return [dict(p, flagged=reading.gaps or ["product_page"]) for p in good]
    if entries:
        return entries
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

    throttle = Throttle(roaster.get("crawl_delay", 0))
    discovered, status = await discover_product_urls(crawler, roaster, max_pages, throttle)
    if status in ("failed", "needs_js"):
        return existing_entries, status
    if status == "ok" and not discovered and existing_entries:
        # Finding nothing is more likely a broken link filter or a restructured
        # page than an empty shop: keep the old data.
        return existing_entries, "needs_js"
    if discovered:
        discovered = collapse_prestashop_variants(discovered, existing_entries)
        discovered = stored_slashes(discovered, existing_entries)
    roast_type_hints = await discover_roast_type_hints(crawler, roaster, max_pages, throttle)

    kept = []
    unread = 0
    pages = await _fetch_product_pages(crawler, discovered, throttle, product_page_config(roaster))
    for url in discovered:
        result, priors = pages.get(url), existing_by_url.get(url, [])
        if not result or not result.success or visible_html_text_length(result.html) < MIN_TEXT_LENGTH:
            kept.extend(priors)
            unread += 1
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

    if status == "ok" and unread > UNREAD_PAGES_FRACTION * len(discovered):
        print(f"  WARNING: {roaster['name']}: {unread} of {len(discovered)} product pages could not be read — reporting 'partial'")
        status = "partial"

    return kept, status


def http_crawler(roaster=None):
    """A crawler without a browser, asking for the roaster's `language` if it has one."""
    headers = {"User-Agent": USER_AGENT}
    if roaster and "language" in roaster:
        headers["Accept-Language"] = roaster["language"]
    return AsyncWebCrawler(crawler_strategy=AsyncHTTPCrawlerStrategy(browser_config=HTTPCrawlerConfig(headers=headers)))


def crossed_out_prices(products):
    """URLs at the two shops whose crossed-out price was stored instead of the sale price, until the fixed rules (#628) read them.

    shortcut: counts any price change on the first day too; drop this once no stored coffee is that old.
    """
    return {e["url"] for slug in ("incuple", "fabbrica-cafe") for e in products.get(slug, []) if e["last_seen"] < "2027-01-02"}


async def run(
    only=None,
    roasters_path=ROASTERS_PATH,
    products_path=PRODUCTS_PATH,
    status_path=STATUS_PATH,
    history_path=HISTORY_PATH,
    flagged_path=None,
    show_entries=False,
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
    # On sale before, but not published because a fact was missing: a first price now isn't news.
    was_hidden = {e["url"] for e in stored if e.get("status") in ("incomplete", "unclear")}
    misread_sales = crossed_out_prices(products)
    long_unread_since = (date.fromisoformat(today) - timedelta(days=UNREAD_ROASTER_DAYS)).isoformat()
    long_unread = {slug for slug, entries in products.items() if entries and max(e["last_seen"] for e in entries) < long_unread_since}
    known_coffees = {e["url"] for e in stored if e.get("status") != "not_a_product"}
    # shortcut: hidden for a missing roast type alone until #373; drop this line once no entry like that is stored.
    products = {slug: [publish_without_roast(e) for e in entries] for slug, entries in products.items()}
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

    # One Playwright crawler per roaster that needs browser-based crawling
    # (issue #27 safety: concurrent arun() on the same Playwright crawler
    # causes navigation state cross-contamination between roasters).
    crawlers_by_slug: dict[str, AsyncWebCrawler] = {}
    crawler_http: AsyncWebCrawler | None = None

    async with AsyncExitStack() as stack:
        crawler_http = await stack.enter_async_context(http_crawler())
        for roaster in roasters:
            if roaster.get("scraper") == "playwright":
                crawlers_by_slug[roaster["slug"]] = await stack.enter_async_context(
                    AsyncWebCrawler(config=BrowserConfig(headless=True, user_agent=USER_AGENT))
                )
            elif "language" in roaster:
                crawlers_by_slug[roaster["slug"]] = await stack.enter_async_context(http_crawler(roaster))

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
        # One that used up its whole time would probably do so again, and the job could run out of time.
        unreached = [
            r for r in roasters
            if statuses[r["name"]] == "failed" and durations[r["name"]] < ROASTER_TIMEOUT_SECONDS
        ]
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
    # Whoever tries one roaster (--only) can't act on the others' streaks.
    escalate_repeated_failures({s: r for s, r in status_records.items() if s in statuses_by_slug} if only else status_records)

    # Price time series (issue #41): appended after every roaster has
    # checkpointed, against the FULL products dict — a roaster skipped this
    # run (--only) simply contributes no new observations, since its prices
    # match what the history already recorded.
    first_seen_after_gap = {e["url"] for slug in long_unread for e in products[slug]} - known_coffees
    not_news = read_by_ai | was_hidden | first_seen_after_gap | misread_sales
    history_rows = build_price_history_rows(products, today, load_last_known_prices(history_path), not_news)
    append_price_history(history_rows, history_path)
    if history_rows:
        print(f"price_history: appended {len(history_rows)} observation(s)")

    if flagged_path:
        # The full config, not just this run's --only selection: the issue replaces the previous one.
        try:
            checked = load_checked_pages()
        except Exception as exc:
            # A typo in that hand-edited file must not fail the run: the day's data isn't committed yet.
            print(f"::warning::data/checked_pages.yaml can't be read, so the flagged list is complete: {exc.__class__.__name__}")
            checked = {}
        flagged_path.write_text(build_flagged_report(products, all_roasters, known_flagged, checked), encoding="utf-8")

    if show_entries:
        lines = []
        for slug, info in sorted(statuses_by_slug.items(), key=lambda item: item[1]["name"].lower()):
            # These two keep the stored entries: nothing was read.
            if info["status"] not in ("failed", "needs_js"):
                lines += ["", f"{info['name']} ({info['status']}):"]
                lines += [f"  {line}" for line in list_entries(products[slug], today)]
        print("\n".join(lines))
        write_entries_summary(lines[1:])

    return statuses


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="limit the run to roasters whose name contains this substring")
    parser.add_argument("--data-dir", type=Path, help="read and write a copy of data/ here instead, for a trial run")
    parser.add_argument("--flagged-report", type=Path, help="write the list of flagged pages here (empty when there are none)")
    parser.add_argument("--write", action="store_true", help="change the real data/, as only the daily workflow should")
    args = parser.parse_args()
    if not args.data_dir and not args.write:
        parser.error("name a folder for a trial copy with --data-dir, or change the real data/ with --write")
    paths = {}
    if args.data_dir:
        args.data_dir.mkdir(parents=True, exist_ok=True)
        for key, path in (("products_path", PRODUCTS_PATH), ("status_path", STATUS_PATH), ("history_path", HISTORY_PATH)):
            paths[key] = args.data_dir / path.name
            if not paths[key].exists():
                shutil.copy(path, paths[key])
    show_entries = bool(args.only and args.data_dir)
    statuses = asyncio.run(run(only=args.only, flagged_path=args.flagged_report, show_entries=show_entries, **paths))
    # Only a trial of chosen roasters: the daily run must go on to save the data of the others.
    if show_entries and not statuses:
        sys.exit("No roaster in roasters.yaml has that in its name.")
    if show_entries and set(statuses.values()) != {"ok"}:
        sys.exit("Not every roaster is ok: see scrape_status above.")


if __name__ == "__main__":
    main()