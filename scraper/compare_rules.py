"""Compare the extraction rules with the stored data, without changing either.

    uv run --directory scraper python compare_rules.py [--only NAME] [--pages DIR] [--report FILE]

Reads every stored URL of the tracked roasters with rules.py and writes a
Markdown report of what matches and what doesn't. `--pages` keeps the fetched
HTML in DIR and reuses it, so working on a rule doesn't hit the shops again.
"""

import argparse
import asyncio
import hashlib
import json
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

from crawl4ai import AsyncWebCrawler, BrowserConfig, HTTPCrawlerConfig
from crawl4ai.async_crawler_strategy import AsyncHTTPCrawlerStrategy

import rules
import scrape


def _tiers(entries):
    return {(e.get("roast_type"), t["weight_g"], t["price"]) for e in entries for t in e["packaging"]}


def compare_url(stored, reading):
    """(verdict, differing fields) for one URL's stored entries against a reading."""
    was_ok = bool(stored) and all(e["status"] == "ok" for e in stored)
    is_ok = bool(reading.entries) and not reading.gaps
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


async def read_roaster(crawler, roaster, entries, today, pages_dir):
    """[(url, stored entries, reading or None when the page couldn't be fetched)]."""
    by_url = {}
    for entry in entries:
        by_url.setdefault(entry["url"], []).append(entry)

    def cached(url):
        return pages_dir / (hashlib.sha1(url.encode()).hexdigest() + ".html") if pages_dir else None

    pages = {u: cached(u).read_text() for u in by_url if pages_dir and cached(u).exists()}
    throttle = [True]
    for url, result in (await scrape._fetch_product_pages(crawler, [u for u in by_url if u not in pages], throttle)).items():
        if result and result.success:
            final = getattr(result, "redirected_url", None) or url
            if urlparse(final).path.rstrip("/") != urlparse(url).path.rstrip("/"):
                continue  # a delisted coffee sent on to a category page
            pages[url] = result.html or ""
            if pages_dir:
                cached(url).write_text(pages[url])
    hints = await scrape.discover_roast_type_hints(crawler, roaster, scrape.MAX_PAGES, throttle)

    results = []
    for url, stored in by_url.items():
        if url not in pages:
            results.append((url, stored, None))
            continue
        shop_tiers = await scrape.extract_shopify_variations(crawler, pages[url], url, throttle)
        reading = rules.read_page(pages[url], url, today, hints.get(url), roaster.get("selectors"), shop_tiers)
        for entry in reading.entries:
            entry["page_hash"] = hashlib.sha256(pages[url].encode()).hexdigest()
            scrape.validate_entry(entry)
        results.append((url, stored, reading))
    return results


def build_report(results_by_name):
    rows, details, totals = [], [], Counter()
    for name, results in sorted(results_by_name.items()):
        counts = Counter()
        for url, stored, reading in results:
            if reading is None:
                counts["unreachable"] += 1
                continue
            verdict, fields = compare_url(stored, reading)
            counts[verdict] += 1
            if verdict in ("lost", "differs", "gained"):
                label = stored[0].get("name") or reading.name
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
    return "\n".join(lines)


async def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--only", help="limit to roasters whose name contains this")
    parser.add_argument("--pages", type=Path, help="directory to keep and reuse fetched HTML in")
    parser.add_argument("--report", type=Path, help="write the report here instead of stdout")
    args = parser.parse_args()
    if args.pages:
        args.pages.mkdir(parents=True, exist_ok=True)
    products = scrape.load_products()
    roasters = [r for r in scrape.load_roasters() if not args.only or args.only.lower() in r["name"].lower()]
    results, limit = {}, asyncio.Semaphore(scrape.CROSS_ROASTER_CONCURRENCY)

    async def one(roaster):
        browser = roaster.get("scraper") == "playwright"
        crawler = (
            AsyncWebCrawler(config=BrowserConfig(headless=True, user_agent=scrape.USER_AGENT))
            if browser
            else AsyncWebCrawler(
                crawler_strategy=AsyncHTTPCrawlerStrategy(
                    browser_config=HTTPCrawlerConfig(headers={"User-Agent": scrape.USER_AGENT})
                )
            )
        )
        async with limit, crawler:
            results[roaster["name"]] = await read_roaster(
                crawler, roaster, products.get(roaster["slug"], []), date.today().isoformat(), args.pages
            )

    await asyncio.gather(*map(one, roasters))
    report = build_report(results)
    if args.report:
        args.report.write_text(report)
        print(report.split("## Details")[0])
    else:
        print(report)


if __name__ == "__main__":
    asyncio.run(main())
