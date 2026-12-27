"""The comparison of two scraper versions on saved pages."""

import json

import compare_versions
import storage
from conftest import FakeCrawler, fake_result
from saved_pages import SavedListings, page_path

SHOP = "https://x.sk"
ROASTER = {"name": "Shop", "slug": "shop", "roast_type_urls": {"filter": f"{SHOP}/filter/"}}
STORED = {
    "name": "Rwanda", "url": f"{SHOP}/rwanda/", "origin": "Rwanda", "process": None, "roast_type": "espresso",
    "status": "ok", "last_seen": "2026-12-20", "packaging": [{"weight_g": 250, "price": 9.0}],
}
PAGE = (
    '<html><head><title>Rwanda</title><meta property="og:type" content="product"><meta property="product:price:amount" content="9.00">'
    "</head><body><main><h1>Rwanda</h1><p>Hmotnosť: 250 g</p></main></body></html>"
)


async def test_a_category_page_is_fetched_once_and_then_read_from_disk(tmp_path):
    url = f"{SHOP}/filter/"
    crawler = FakeCrawler({url: fake_result(html="<p>", links={"internal": [{"href": f"{SHOP}/rwanda/"}]}, url=url)})
    first = await SavedListings(tmp_path, crawler).arun(url)
    offline = SavedListings(tmp_path)
    again = await offline.arun(url)
    assert (crawler.calls, again.links, again.html) == ([url], first.links, first.html)
    assert not (await offline.arun(f"{SHOP}/espresso/")).success
    assert offline.missing == [f"{SHOP}/espresso/"]


def test_the_next_scrape_is_played_from_saved_pages(tmp_path):
    page_path(tmp_path, STORED["url"]).write_text(PAGE)
    listing = {"url": f"{SHOP}/filter/", "redirected_url": None, "html": "", "links": {"internal": [{"href": STORED["url"]}]}}
    page_path(tmp_path, f"{SHOP}/filter/").with_suffix(".listing.json").write_text(json.dumps(listing))
    unsaved = dict(STORED, url=f"{SHOP}/kenya/")
    kept, read, missing = compare_versions.read_roaster(ROASTER, [STORED, unsaved], tmp_path, "2026-12-28")
    assert (kept[0]["roast_type"], kept[1], read, missing) == ("filter", unsaved, 1, [])
    storage.validate_entry(kept[0])


def _played(entries, news=()):
    return {"kept": {"shop": entries}, "news": list(news), "read": 1, "missing_listings": []}


def test_the_report_names_what_leaves_and_what_is_only_news_in_one_version():
    gone = dict(STORED, status="not_a_product")
    report = compare_versions.describe(_played([STORED], ["old"]), _played([gone], ["old", "false"]))
    assert "LEAVES THE SITE" in report and "On the site: 1 -> 0, of which 1 leave" in report
    assert "news (1)" in report and "- false" in report
    both = compare_versions.describe(_played([STORED]), _played([STORED, dict(STORED, roast_type="filter")]))
    assert "roast_type: `['espresso']` -> `['espresso', 'filter']`" in both and "origin" not in both
    # The date alone is no difference.
    assert "0 coffees differ" in compare_versions.describe(_played([STORED]), _played([dict(STORED, last_seen="2026-12-28")]))
