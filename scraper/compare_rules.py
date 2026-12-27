"""Compare the extraction rules with the stored data, without changing either.

    uv run --directory scraper python compare_rules.py [--only NAME] [--discover] [--pages DIR] [--report FILE]
    uv run --directory scraper python compare_rules.py --url URL [--pages DIR]

Reads every stored URL of the tracked roasters with rules.py and writes a
Markdown report of what matches, what doesn't, and every page still flagged.
`--discover` also reads coffees the shop lists now but data/products.yaml doesn't
have. `--pages` keeps the fetched HTML, category pages included, in DIR and reuses
it, so working on a rule doesn't hit the shops again. `--url` shows what the rules see on one page.
"""

import argparse
import asyncio
import re
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

from crawl4ai import AsyncWebCrawler, BrowserConfig, HTTPCrawlerConfig
from crawl4ai.async_crawler_strategy import AsyncHTTPCrawlerStrategy

import discovery
import rules
import scrape
import storage
from saved_pages import SavedListings, page_path


ROAST_HINT_RE = re.compile(r"espresso|filter|filtr|omni|prazeni|roast|kapsul|drip|vhodn|priprav")
# Consecutive failed pages after which a shop is left alone.
MAX_REFUSALS = 5


def _tiers(entries):
    return {(e.get("roast_type"), t["weight_g"], t["price"]) for e in entries for t in e["packaging"]}


def compare_url(stored, reading):
    """(verdict, differing fields) for one URL's stored entries against a reading."""
    was_ok = bool(stored) and all(e["status"] == "ok" for e in stored)
    # A coffee published without its roast type loses nothing when that is still missing.
    known_gaps = stored[0].get("missing_fields", []) if was_ok else []
    is_ok = bool(reading.entries) and set(reading.gaps) <= set(known_gaps)
    if not was_ok:
        return ("gained" if is_ok else "still_hidden"), []
    if not is_ok:
        return "lost", reading.gaps or [reading.outcome]
    old, new = stored[0], reading.entries[0]
    differs = [f for f in ("origin", "process") if old.get(f) != new.get(f)]
    if {e["roast_type"] for e in stored} != {e["roast_type"] for e in reading.entries}:
        differs.append("roast_type")
    if {t[1:] for t in _tiers(stored)} != {t[1:] for t in _tiers(reading.entries)}:
        differs.append("packaging")
    return ("differs" if differs else "same"), differs


async def fetch_pages(crawler, urls, throttle):
    """Yield (url, result) one by one, stopping when the shop stops answering."""
    failures = 0
    for url in urls:
        result = (await discovery._fetch_product_pages(crawler, [url], throttle)).get(url)
        # A dead link (404) says nothing about the shop itself.
        gone = result and "HTTP 404" in str(getattr(result, "error_message", ""))
        refused = not (result and result.success) and not gone
        failures = failures + 1 if refused else 0
        yield url, result
        if failures == MAX_REFUSALS:
            print(f"  WARNING: {url}: {MAX_REFUSALS} pages in a row failed, leaving this shop alone")
            return


async def read_roaster(crawler, roaster, entries, today, pages_dir, discover=False):
    """[(url, stored entries, reading or None when the page couldn't be fetched)]."""
    by_url = {}
    for entry in entries:
        by_url.setdefault(entry["url"], []).append(entry)

    throttle = discovery.Throttle(roaster.get("crawl_delay", 0))
    if discover:
        found, status = await discovery.discover_product_urls(crawler, roaster, discovery.MAX_PAGES, throttle)
        print(f"  {roaster['name']}: discovery {status}, {len(found or [])} pages, {len(set(found or []) - set(by_url))} new")
        by_url = {url: by_url.get(url, []) for url in [*(found or []), *by_url]}

    def cached(url):
        return page_path(pages_dir, url)

    pages = {u: cached(u).read_text() for u in by_url if pages_dir and cached(u).exists()}
    async for url, result in fetch_pages(crawler, [u for u in by_url if u not in pages], throttle):
        if result and result.success:
            final = getattr(result, "redirected_url", None) or url
            if urlparse(final).path.rstrip("/") != urlparse(url).path.rstrip("/"):
                continue  # a delisted coffee sent on to a category page
            pages[url] = result.html or ""
            if pages_dir:
                cached(url).write_text(pages[url])
    listings = SavedListings(pages_dir, crawler) if pages_dir else crawler
    hints = await discovery.discover_roast_type_hints(listings, roaster, discovery.MAX_PAGES, throttle)

    results = []
    for url, stored in by_url.items():
        if url not in pages:
            results.append((url, stored, None))
            continue
        reading = rules.read_page(pages[url], url, today, hints.get(url), roaster.get("selectors"))
        for entry in reading.entries:
            storage.validate_entry(entry)
        results.append((url, stored, reading))
    return results


def build_report(results_by_name):
    rows, details, flagged, totals = [], [], [], Counter()
    for name, results in sorted(results_by_name.items()):
        counts = Counter()
        # Listing order varies between runs; sorted reports can be diffed.
        for url, stored, reading in sorted(results, key=lambda r: r[0]):
            if reading is None:
                counts["unreachable"] += 1
                continue
            verdict, fields = compare_url(stored, reading)
            counts[verdict] += 1
            if reading.gaps:
                flagged.append(f"- **{name}** {', '.join(reading.gaps)}: [{reading.name}]({url})")
            if verdict in ("lost", "differs", "gained"):
                label = (stored[0].get("name") if stored else None) or reading.name
                details.append(f"- **{name}** {verdict} ({', '.join(fields) or '-'}): [{label}]({url})")
                if verdict == "differs":
                    for field in fields:
                        old = sorted(map(str, _tiers(stored))) if field == "packaging" else [e.get(field) for e in stored]
                        new = (
                            sorted(map(str, _tiers(reading.entries)))
                            if field == "packaging"
                            else [e.get(field) for e in reading.entries]
                        )
                        details.append(f"  - {field}: stored `{old}`, rules `{new}`")
        totals += counts
        rows.append((name, counts))
    published = totals["same"] + totals["differs"] + totals["lost"]
    kept = totals["same"] + totals["differs"]
    columns = ("same", "differs", "lost", "gained", "still_hidden", "unreachable")
    lines = [
        "# Extraction rules compared with the stored data",
        "",
        f"Published coffees the rules fully extract: **{kept} of {published}**"
        + (f" ({kept / published:.0%})" if published else ""),
        "",
        "| Roaster | " + " | ".join(columns) + " |",
        "|---" * (len(columns) + 1) + "|",
    ]
    lines += [f"| {name} | " + " | ".join(str(counts[c]) for c in columns) + " |" for name, counts in rows]
    lines += ["| **All** | " + " | ".join(str(totals[c]) for c in columns) + " |", "", "## Details", "", *details, ""]
    lines += [f"## Flagged pages ({len(flagged)})", "", *flagged, ""]
    return "\n".join(lines)


def http_crawler():
    config = HTTPCrawlerConfig(headers={"User-Agent": discovery.USER_AGENT})
    return AsyncWebCrawler(crawler_strategy=AsyncHTTPCrawlerStrategy(browser_config=config))


def explain(html, url, selectors=None):
    """What the rules see on one page, for working out why a fact is missing."""
    reading = rules.read_page(html, url, date.today().isoformat(), selectors=selectors)
    lines = rules.page_lines(rules.own_content(html, selectors))
    out = [f"{reading.outcome}: {reading.name}", f"gaps: {', '.join(reading.gaps) or 'none'}"]
    for e in reading.entries:
        out.append(f"entry: {e['origin']}, {e['process']}, {e['roast_type']}, {e['packaging']}")
    for title, labels in (("origin", rules.ORIGIN_LABELS), ("origin detail", rules.ORIGIN_DETAIL_LABELS),
                          ("process", rules.PROCESS_LABELS), ("weight", rules.WEIGHT_LABELS)):
        out.append(f"{title} labels: {rules.labelled_values(lines, labels)}")
    roast = [line for line in lines if ROAST_HINT_RE.search(rules._fold(line))]
    return "\n".join([*out, f"lines about roast: {roast}", "", "text the rules read:", *lines])


async def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--only", help="limit to roasters whose name contains this")
    parser.add_argument("--discover", action="store_true", help="also read coffees the shop lists but we don't store")
    parser.add_argument("--url", help="show what the rules see on this one page")
    parser.add_argument("--pages", type=Path, help="directory to keep and reuse fetched HTML in")
    parser.add_argument("--report", type=Path, help="write the report here instead of stdout")
    args = parser.parse_args()
    if args.pages:
        args.pages.mkdir(parents=True, exist_ok=True)
    if args.url:
        path = page_path(args.pages, args.url) if args.pages else None
        if path and path.exists():
            html = path.read_text()
        else:
            async with http_crawler() as crawler:
                result = await crawler.arun(args.url, config=discovery.FETCH_CONFIG)
            if not result.success:
                raise SystemExit(f"could not fetch {args.url}: {result.error_message}")
            html = result.html or ""
        host = urlparse(args.url).netloc.removeprefix("www.")
        roaster = next((r for r in storage.load_roasters() if host in r["scrape_url"]), {})
        print(explain(html, args.url, roaster.get("selectors")))
        return
    products = storage.load_products()
    roasters = [r for r in storage.load_roasters() if not args.only or args.only.lower() in r["name"].lower()]
    results, limit = {}, asyncio.Semaphore(scrape.CROSS_ROASTER_CONCURRENCY)

    async def one(roaster):
        browser = roaster.get("scraper") == "playwright"
        crawler = (
            AsyncWebCrawler(config=BrowserConfig(headless=True, user_agent=discovery.USER_AGENT))
            if browser
            else http_crawler()
        )
        try:
            async with limit, crawler:
                results[roaster["name"]] = await read_roaster(
                    crawler, roaster, products.get(roaster["slug"], []), date.today().isoformat(), args.pages, args.discover
                )
        except Exception as exc:
            # Escaping here would cancel the other shops, and their browsers can hang on that.
            print(f"  ERROR: {roaster['name']}: not in the report: {exc!r}")

    await asyncio.gather(*map(one, roasters))
    report = build_report(results)
    if args.report:
        args.report.write_text(report)
        print(report.split("## Details")[0])
    else:
        print(report)


if __name__ == "__main__":
    asyncio.run(main())
