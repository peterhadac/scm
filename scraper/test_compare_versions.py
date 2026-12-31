"""The comparison of two scraper versions on saved pages."""

import json

import pytest

import compare_versions
import discovery
import rules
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


@pytest.mark.parametrize("link", [STORED["url"], STORED["url"].rstrip("/")])
def test_the_next_scrape_is_played_from_saved_pages(tmp_path, link):
    page_path(tmp_path, STORED["url"]).write_text(PAGE)
    listing = {"url": f"{SHOP}/filter/", "redirected_url": None, "html": "", "links": {"internal": [{"href": link}]}}
    page_path(tmp_path, f"{SHOP}/filter/").with_suffix(".listing.json").write_text(json.dumps(listing))
    unsaved = dict(STORED, url=f"{SHOP}/kenya/")
    played = compare_versions.read_roaster(ROASTER, [STORED, unsaved], tmp_path, "2026-12-28")
    assert (played["kept"][0]["roast_type"], played["kept"][1]) == ("filter", unsaved)
    assert (played["read"], played["unsaved"], played["missing_listings"]) == (1, [unsaved["url"]], [])


@pytest.mark.parametrize("broken", [ValueError("boom"), {"process": "sun-dried"}])
def test_a_page_the_scrape_would_reject_costs_only_that_coffee(tmp_path, monkeypatch, broken):
    def read_page(*args):
        if isinstance(broken, Exception):
            raise broken
        return rules.PageReading(rules.COFFEE, [dict(STORED, **broken)], [], "Rwanda")

    monkeypatch.setattr(rules, "read_page", read_page)
    page_path(tmp_path, STORED["url"]).write_text(PAGE)
    [kept] = compare_versions.read_roaster(dict(ROASTER, roast_type_urls={}), [STORED], tmp_path, "2026-12-28")["kept"]
    assert kept == dict(STORED, flagged=["error"])


def test_a_link_filter_that_loses_coffees_is_reported(tmp_path, monkeypatch):
    monkeypatch.setattr(discovery, "looks_like_product_link", lambda url: False)
    played = compare_versions.read_roaster(dict(ROASTER, roast_type_urls={}), [STORED], tmp_path, "2026-12-28")
    assert played["filtered"] == [STORED["url"]]
    report = compare_versions.describe(_played([STORED]), _played([STORED]) | {"filtered": played["filtered"]})
    assert f"would leave the site**: 1\n- {STORED['url']}" in report


def _played(entries, news=()):
    return {"kept": {"shop": entries}, "news": list(news), "read": 1, "unsaved": [], "filtered": [], "missing_listings": []}


def test_the_report_names_what_leaves_and_what_is_only_news_in_one_version():
    gone = dict(STORED, status="not_a_product")
    report = compare_versions.describe(_played([STORED], ["old"]), _played([gone], ["old", "false"]))
    assert "LEAVES THE SITE" in report and "On the site: 1 -> 0, of which 1 leave" in report
    assert "news (1)" in report and "- false" in report
    both = compare_versions.describe(_played([STORED]), _played([STORED, dict(STORED, roast_type="filter")]))
    assert "roast_type: `['espresso']` -> `['espresso', 'filter']`" in both and "origin" not in both
    # The date alone is no difference.
    assert "0 coffees differ" in compare_versions.describe(_played([STORED]), _played([dict(STORED, last_seen="2026-12-28")]))
