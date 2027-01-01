"""Compare this version of the scraper with another one, on saved shop pages.

    uv run --directory scraper python compare_versions.py --pages DIR [--base REF]

Plays the next scrape twice, with the code and config of `--base` (default: origin/main)
and with this checkout's, and prints what differs: every coffee read or kept
differently, and price-history rows the "This week" page would report as news.
Both start from this checkout's data/. Needs no network: fill DIR first with
`compare_rules.py --pages DIR`. A stored coffee without a saved page stays as it is.

It plays only stored coffees and doesn't look for products in the shops' listings, so a
newly listed coffee isn't covered. Of a change in discovery.py it checks only whether the
stored links still pass the link filters: do a full trial run for that.
"""

import argparse
import asyncio
import io
import json
import subprocess
import sys
import tarfile
import tempfile
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Two versions run side by side, each with this many processes.
WORKERS = 3


def read_roaster(roaster, stored, pages_dir, today):
    """What the next scrape would keep, and what it couldn't be told from."""
    # Imported here, because main() decides which version's modules these are.
    import discovery
    import rules
    import scrape
    import storage
    from saved_pages import SavedListings, page_path

    listings = SavedListings(pages_dir)
    hints = asyncio.run(discovery.discover_roast_type_hints(listings, roaster, discovery.MAX_PAGES, None))
    by_url = {}
    for entry in scrape.purge_non_coffee(stored):
        by_url.setdefault(entry["url"], []).append(entry)
    kept, unsaved = [], []
    # Without the coffee's own link text, which only the listing has.
    filtered = [u for u in by_url if not discovery.looks_like_product_link(u) or discovery._is_non_coffee_url(u)]
    for url, priors in by_url.items():
        path = page_path(pages_dir, url)
        if not path.exists():
            kept += priors
            unsaved.append(url)
            continue
        # As in scrape.process_roaster(), which older versions don't offer in parts.
        try:
            reading = rules.read_page(path.read_text(), url, today, hints.get(url), roaster.get("selectors"))
            for entry in reading.entries:
                storage.validate_entry(entry)
        except Exception as exc:
            print(f"WARNING: could not read {url}: {exc.__class__.__name__}: {str(exc)[:200]}", file=sys.stderr)
            reading = rules.PageReading(rules.UNCLEAR, gaps=["error"], name=next((p.get("name") for p in priors), None))
        kept += scrape.merge_reading(url, priors, reading, today)
    return {"kept": kept, "read": len(by_url) - len(unsaved), "unsaved": unsaved, "filtered": filtered, "missing_listings": listings.missing}


def play(version, data, pages_dir, out):
    """Write to `out` what one version's next scrape would keep and record as news."""
    sys.path[:0] = [str(version / "scraper")]
    import scrape
    import storage

    today = date.today().isoformat()
    products = storage.load_products(data / "products.yaml")
    stored = [e for entries in products.values() for e in entries]
    # The same reasons as in scrape.run() why a first price isn't news. Older versions don't have the last one.
    not_news = {e["url"] for e in stored if "page_hash" in e or e.get("status") in ("incomplete", "unclear")}
    not_news |= getattr(scrape, "crossed_out_prices", lambda _: set())(products)
    roasters = [r for r in storage.load_roasters() if r["slug"] in products]
    with ProcessPoolExecutor(WORKERS) as pool:
        jobs = [
            pool.submit(read_roaster, r, [scrape.publish_without_roast(e) for e in products[r["slug"]]], pages_dir, today)
            for r in roasters
        ]
        results = [job.result() for job in jobs]
    kept = {r["slug"]: result["kept"] for r, result in zip(roasters, results, strict=True)}
    last_known = storage.load_last_known_prices(data / "price_history.csv")
    rows = storage.build_price_history_rows(kept, today, last_known, not_news)
    out.write_text(json.dumps({
        "kept": kept,
        "news": [f"{r['roaster']}: {r['name']}, {r['weight_g']} g {r['variant']} {r['roast_type']}: {r['price']} €" for r in rows if not r["correction"]],
        "read": sum(result["read"] for result in results),
        **{key: [url for result in results for url in result[key]] for key in ("unsaved", "filtered", "missing_listings")},
    }))


def _by_url(kept):
    """{url: its entries without the date}."""
    out = {}
    for entries in kept.values():
        for e in entries:
            out.setdefault(e["url"], []).append({k: v for k, v in e.items() if k != "last_seen"})
    return out


def describe(old, new):
    """Markdown report of what changes between two played scrapes."""
    before, after = _by_url(old["kept"]), _by_url(new["kept"])
    published = [{u for u, es in side.items() if any(e["status"] == "ok" for e in es)} for side in (before, after)]
    lines, changed = [], 0
    for url in sorted(before.keys() | after.keys()):
        a, b = before.get(url, []), after.get(url, [])
        if a == b:
            continue
        changed += 1
        name = next((e["name"] for e in [*b, *a] if e.get("name")), url)
        mark = " **LEAVES THE SITE**" if url in published[0] - published[1] else " (new on the site)" if url in published[1] - published[0] else ""
        lines.append(f"- [{name}]({url}){mark}")
        if b and all(e["status"] == "not_a_product" for e in b):
            lines.append("  - no longer a coffee")
            continue
        # One line per fact that differs. A coffee sold in both roasts has two entries, mostly with the same facts.
        for key in sorted({k for e in [*a, *b] for k in e}):
            was, now = ([v for i, v in enumerate(vs) if v not in vs[:i]] for vs in ([e.get(key) for e in side] for side in (a, b)))
            if was != now:
                lines.append(f"  - {key}: `{was}` -> `{now}`")
    lost_links = sorted(set(new["filtered"]) - set(old["filtered"]))
    news = [row for row in new["news"] if row not in old["news"]]
    return "\n".join([
        f"{new['read']} saved pages read, {changed} coffees differ. "
        f"On the site: {len(published[0])} -> {len(published[1])}, of which {len(published[0] - published[1])} leave.",
        f"Not compared, because their page isn't saved: {len(new['unsaved'])} coffees, "
        f"{len(published[0] & set(new['unsaved']))} of them on the site.",
        f"Links only this version filters out, so these coffees **would leave the site**: {len(lost_links)}",
        *(f"- {url}" for url in lost_links),
        f"Category pages not saved, so their roasts are not compared: {len(new['missing_listings'])}",
        *(f"- {url}" for url in new["missing_listings"]),
        "", f"## Only this version reports as news ({len(news)})", "", *(f"- {row}" for row in news),
        "", f"## Differences ({changed})", "", *lines, "",
    ])


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--pages", type=Path, required=True, help="directory filled by compare_rules.py --pages")
    parser.add_argument("--base", default="origin/main", help="git ref to compare with (default: origin/main)")
    parser.add_argument("--play", nargs=2, type=Path, metavar=("VERSION", "OUT"), help=argparse.SUPPRESS)
    args = parser.parse_args()
    pages = args.pages.resolve()
    if args.play:
        return play(args.play[0], ROOT / "data", pages, args.play[1])
    archive = subprocess.run(
        ["git", "archive", args.base, "scraper", "data", "roasters.yaml", "roasters.schema.yaml"],
        cwd=ROOT, check=True, capture_output=True,
    ).stdout
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            tar.extractall(Path(tmp, "base"), filter="data")
        sides = {"old": Path(tmp, "base"), "new": ROOT}
        runs = [
            subprocess.Popen([sys.executable, __file__, "--pages", pages, "--play", version, Path(tmp, side)])
            for side, version in sides.items()
        ]
        if any([run.wait() for run in runs]):
            raise SystemExit("one version could not be played, see the error above")
        print(describe(*(json.loads(Path(tmp, side).read_text()) for side in sides)))


if __name__ == "__main__":
    main()
