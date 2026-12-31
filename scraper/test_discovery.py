"""Tests for discovery.py: which links are products, pagination, retries, politeness. No network."""

from pathlib import Path

import pytest

import discovery
from conftest import FakeCrawler, _listing_roaster, _ok_prior_entry, fake_result, listing_result


# --- looks_like_product_link -------------------------------------------------


@pytest.mark.parametrize(
    "href",
    [
        "https://x.sk/ro",
        "https://x.sk/it/",
        "https://x.sk/kosik/",
        "https://x.sk/prihlasenie/",
        "https://x.sk/kontakt/",
        "https://x.sk/vop/",
        "https://x.sk/b2b/",
        "https://x.sk/sluzby/",
        "https://x.sk/news/colombia-el-rubi",
        # issue #37: category / brand / account / legal listings that used to
        # slip through and get cached as not_a_product (1,042 entries strong)
        "https://x.sk/kategoria/zrnkova-kava/",
        "https://x.sk/kategoria-produktu/espresso/",
        "https://x.sk/znacka/la-marzocco/",
        "https://x.sk/moj-ucet/",
        "https://x.sk/odstupenie-od-zmluvy/",
        "https://x.sk/clanky/ako-pripravit-v60/",
        "https://x.sk/collections/filter-coffee",  # Shopify collection listing
        "https://x.sk/velkoobchod/",
        "https://x.sk/prislusenstvo/salky/",
        "https://x.sk/",  # bare site root, never a product page
        "https://x.sk",
        "https://x.sk/sk",  # language home page
        "https://x.sk/en/",
    ],
)
def test_looks_like_product_link_rejects_site_plumbing(href):
    assert discovery.looks_like_product_link(href) is False


@pytest.mark.parametrize(
    "href",
    [
        "https://x.sk/rwanda/",
        "https://x.sk/produkty/kolumbia-huila/",
        # issue #37: exact-segment matching must not reject product slugs
        # that merely CONTAIN a blocked word as a substring
        "https://x.sk/produkt/kava-info-brazil/",
        "https://x.sk/produkt/vychutnajte-si-etiopiu/",  # contains "chut"
        # Shopify nests real product pages under a collection
        "https://x.sk/collections/filter/products/ethiopia-sidamo",
    ],
)
def test_looks_like_product_link_accepts_plausible_products(href):
    assert discovery.looks_like_product_link(href) is True


# --- find_next_page_url (offline) -------------------------------------------


def test_find_next_page_url_rel_next_link():
    html = '<html><head><link rel="next" href="/shop?page=2"></head><body></body></html>'
    assert discovery.find_next_page_url(html, "https://x.sk/shop") == "https://x.sk/shop?page=2"


def test_find_next_page_url_anchor_class():
    html = '<a class="pagination__next" href="/shop/page/2">Next</a>'
    assert discovery.find_next_page_url(html, "https://x.sk/shop") == "https://x.sk/shop/page/2"


def test_find_next_page_url_slovak_text():
    html = '<div class="pager"><a href="?page=3">Ďalšia</a></div>'
    assert (
        discovery.find_next_page_url(html, "https://x.sk/shop?page=2")
        == "https://x.sk/shop?page=3"
    )


def test_find_next_page_url_none_when_absent():
    html = "<html><body><div class='product'>Coffee</div></body></html>"
    assert discovery.find_next_page_url(html, "https://x.sk/shop") is None


def test_find_next_page_url_ignores_self_reference():
    # A "next" link pointing back at the current URL must not create a loop.
    html = '<a rel="next" href="https://x.sk/shop">Next</a>'
    assert discovery.find_next_page_url(html, "https://x.sk/shop") is None


# --- discover_product_urls (async, offline via FakeCrawler) ------------------


@pytest.mark.asyncio
async def test_discover_product_urls_collects_internal_links():
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/rwanda/", "text": "Rwanda"},
                        {"href": "https://x.sk/kosik/", "text": "Košík"},
                    ]
                },
                url="https://x.sk/",
            )
        }
    )
    discovered, status = await discovery.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert status == "ok"
    assert discovered == {"https://x.sk/rwanda/"}  # /kosik/ filtered out


@pytest.mark.asyncio
async def test_discover_product_urls_strips_query_string_before_dedup():
    # WooCommerce filter-widget/sort/add-to-cart links attach query params to
    # the listing page itself — without stripping them, each variant would be
    # discovered as a distinct URL and re-fetched/re-classified every run.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/shop?filter_hmotnost=250-g", "text": "250g"},
                        {"href": "https://x.sk/shop?add-to-cart=1909", "text": "Add"},
                        {"href": "https://x.sk/rwanda/?utm_source=x", "text": "Rwanda"},
                    ]
                },
                url="https://x.sk/shop",
            )
        }
    )
    discovered, status = await discovery.discover_product_urls(
        crawler, {"url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"}
    )
    assert status == "ok"
    # Both query-string variants of the listing page collapse to the one bare
    # URL, and the tracked product link loses its query string too.
    assert discovered == {"https://x.sk/rwanda/"}  # the listing itself is no coffee


@pytest.mark.asyncio
async def test_discover_product_urls_rejects_dangerous_schemes():
    # A poisoned page's link (or a future crawl4ai internal-link change)
    # must never let a javascript:/data: URI reach `discovered` — it's stored
    # verbatim in products.yaml and rendered as a clickable href on the site.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/rwanda/", "text": "Rwanda"},
                        {"href": "javascript:alert(1)", "text": "Kenya"},
                        {"href": "data:text/html,<script>alert(1)</script>", "text": "Guatemala"},
                    ]
                },
                url="https://x.sk/",
            )
        }
    )
    discovered, status = await discovery.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert status == "ok"
    assert discovered == {"https://x.sk/rwanda/"}


@pytest.mark.asyncio
async def test_discover_product_urls_rejects_offdomain_link():
    # An off-domain link (e.g. a phishing pivot injected into a poisoned
    # roaster page) must be dropped even though it otherwise looks like a
    # plausible product link.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/rwanda/", "text": "Rwanda"},
                        {"href": "https://evil-phish.example/kenya/", "text": "Kenya"},
                    ]
                },
                url="https://x.sk/",
            )
        }
    )
    discovered, status = await discovery.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert status == "ok"
    assert discovered == {"https://x.sk/rwanda/"}


@pytest.mark.asyncio
async def test_discover_product_urls_follows_pagination():
    long_text = "x" * 200
    page1 = fake_result(
        html=f'<a rel="next" href="/shop?page=2">Next</a>{long_text}',
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html=long_text,
        links={"internal": [{"href": "https://x.sk/coffee-b/", "text": "B"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1, "https://x.sk/shop?page=2": page2})
    discovered, status = await discovery.discover_product_urls(crawler, {"url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"})
    assert status == "ok"
    assert discovered == {"https://x.sk/coffee-a/", "https://x.sk/coffee-b/"}


@pytest.mark.asyncio
async def test_discover_product_urls_failed_when_first_page_unreachable():
    crawler = FakeCrawler({})  # no responses -> fake_result(success=False)
    discovered, status = await discovery.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert discovered is None
    assert status == "failed"


@pytest.mark.asyncio
async def test_discover_product_urls_needs_js_when_text_too_short():
    crawler = FakeCrawler({"https://x.sk/": fake_result(html="<div>hi</div>")})
    discovered, status = await discovery.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert discovered is None
    assert status == "needs_js"


# --- _crawl_listing_links pagination completeness (issue #22) ----------------


@pytest.mark.asyncio
async def test_crawl_listing_links_reports_complete_on_natural_end():
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler({"https://x.sk/": fake_result(html=html, url="https://x.sk/")})
    urls, first_result, pagination_status = await discovery._crawl_listing_links(crawler, "https://x.sk/")
    assert pagination_status == "complete"


@pytest.mark.asyncio
async def test_crawl_listing_links_reports_failed_midway_on_page2_fetch_failure():
    # Page 1 succeeds and links to page 2; page 2's fetch fails outright
    # (not in the fake crawler's responses -> success=False) — a transient
    # timeout mid-pagination, not a natural end.
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1})  # page 2 deliberately absent
    urls, first_result, pagination_status = await discovery._crawl_listing_links(crawler, "https://x.sk/shop")
    assert pagination_status == "failed_midway"
    assert urls == {"https://x.sk/coffee-a/"}  # page 1's links are still returned


@pytest.mark.asyncio
async def test_crawl_listing_links_page1_failure_is_not_failed_midway():
    # A first-page failure is a total discovery failure (reported via
    # first_result being unsuccessful/None), not "partial progress that
    # should be preserved" — pagination_status must stay "complete" so
    # discover_product_urls's existing "failed" handling isn't shadowed by
    # the new partial-discovery path.
    crawler = FakeCrawler({})  # every fetch fails
    urls, first_result, pagination_status = await discovery._crawl_listing_links(crawler, "https://x.sk/")
    assert pagination_status == "complete"
    assert first_result.success is False


@pytest.mark.asyncio
async def test_crawl_listing_links_reports_capped_when_max_pages_hit_with_more_linked():
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html='<a rel="next" href="/shop?page=3">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-b/", "text": "B"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1, "https://x.sk/shop?page=2": page2})
    urls, first_result, pagination_status = await discovery._crawl_listing_links(
        crawler, "https://x.sk/shop", max_pages=2
    )
    assert pagination_status == "capped"
    assert urls == {"https://x.sk/coffee-a/", "https://x.sk/coffee-b/"}


@pytest.mark.asyncio
async def test_crawl_listing_links_not_capped_when_max_pages_hit_with_no_further_link():
    # max_pages happens to equal the true page count exactly, and the last
    # page has no next link — this is a natural end, not a cap; the cap
    # signal must only fire when a further page was left unvisited.
    page1 = fake_result(
        html="x" * 200,  # no next link at all
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1})
    urls, first_result, pagination_status = await discovery._crawl_listing_links(
        crawler, "https://x.sk/shop", max_pages=1
    )
    assert pagination_status == "complete"


# --- discover_product_urls "partial" status (issue #22) ----------------------


@pytest.mark.asyncio
async def test_discover_product_urls_partial_on_mid_pagination_failure(capsys):
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1})
    roaster = {"name": "Test Roastery", "url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"}
    discovered, status = await discovery.discover_product_urls(crawler, roaster)
    assert status == "partial"
    assert discovered == {"https://x.sk/coffee-a/"}
    assert "Test Roastery" in capsys.readouterr().out


@pytest.mark.asyncio
async def test_discover_product_urls_partial_on_max_pages_cap(capsys):
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html='<a rel="next" href="/shop?page=3">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-b/", "text": "B"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1, "https://x.sk/shop?page=2": page2})
    roaster = {"name": "Test Roastery", "url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"}
    discovered, status = await discovery.discover_product_urls(crawler, roaster, max_pages=2)
    assert status == "partial"
    assert discovered == {"https://x.sk/coffee-a/", "https://x.sk/coffee-b/"}
    out = capsys.readouterr().out
    assert "Test Roastery" in out
    assert "MAX_PAGES" in out


# --- discover_roast_type_hints (async, offline via FakeCrawler) --------------


@pytest.mark.asyncio
async def test_discover_roast_type_hints_tags_urls_by_category():
    html_a = "<html><body>listing</body></html>" + "x" * 200
    html_b = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/espresso/": fake_result(
                html=html_a,
                links={"internal": [{"href": "https://x.sk/rwanda/", "text": "Rwanda"}, {"href": "https://x.sk/peru/", "text": "Peru"}]},
                url="https://x.sk/espresso/",
            ),
            "https://x.sk/filter/": fake_result(
                html=html_b,
                links={"internal": [{"href": "https://x.sk/kenya/", "text": "Kenya"}, {"href": "https://x.sk/peru/", "text": "Peru"}]},
                url="https://x.sk/filter/",
            ),
        }
    )
    roaster = {
        "url": "https://x.sk/",
        "scrape_url": "https://x.sk/",
        "roast_type_urls": {"espresso": "https://x.sk/espresso/", "filter": "https://x.sk/filter/"},
    }
    hints = await discovery.discover_roast_type_hints(crawler, roaster)
    expected = {"https://x.sk/rwanda": ("espresso", True), "https://x.sk/kenya": ("filter", True), "https://x.sk/peru": ("filter", False)}
    # With and without the slash, in case the coffee is stored the other way.
    assert hints == expected | {f"{url}/": hint for url, hint in expected.items()}


@pytest.mark.asyncio
async def test_discover_roast_type_hints_empty_when_not_configured():
    crawler = FakeCrawler({})
    hints = await discovery.discover_roast_type_hints(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert hints == {}
    assert crawler.calls == []  # no wasted crawl for roasters without the config


@pytest.mark.asyncio
async def test_discover_roast_type_hints_failed_category_contributes_nothing():
    # A failed/unreachable category page is a missing hint, not a roaster
    # failure — the other configured category still contributes normally.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/filter/": fake_result(
                html=html,
                links={"internal": [{"href": "https://x.sk/kenya/", "text": "Kenya"}]},
                url="https://x.sk/filter/",
            ),
        }
    )
    roaster = {
        "url": "https://x.sk/",
        "scrape_url": "https://x.sk/",
        "roast_type_urls": {"espresso": "https://x.sk/unreachable/", "filter": "https://x.sk/filter/"},
    }
    hints = await discovery.discover_roast_type_hints(crawler, roaster)
    # Not "only": it could be in the listing nobody could read.
    assert hints == dict.fromkeys(["https://x.sk/kenya/", "https://x.sk/kenya"], ("filter", False))


# --- politeness delay (issue #27) --------------------------------------------


@pytest.mark.asyncio
async def test_politeness_wait_skips_the_first_fetch_then_sleeps(monkeypatch):
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(discovery.asyncio, "sleep", recording_sleep)

    throttle = discovery.Throttle()
    await discovery._politeness_wait(throttle)  # this roaster's very first fetch: no sleep
    assert sleep_calls == []
    await discovery._politeness_wait(throttle)
    await discovery._politeness_wait(throttle)
    assert sleep_calls == [discovery.POLITENESS_DELAY_SECONDS, discovery.POLITENESS_DELAY_SECONDS]


@pytest.mark.asyncio
async def test_politeness_wait_disabled_when_throttle_is_none(monkeypatch):
    # throttle=None is the "fetching a single URL in isolation" case (e.g.
    # a direct unit test of a helper) — never sleeps, regardless of how
    # many times it's called.
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(discovery.asyncio, "sleep", recording_sleep)

    await discovery._politeness_wait(None)
    await discovery._politeness_wait(None)
    assert sleep_calls == []


@pytest.mark.asyncio
async def test_fetch_product_pages_pairs_each_url_with_its_own_page():
    urls = [f"https://x.sk/{i}" for i in range(5)]
    crawler = FakeCrawler({u: fake_result(html=u) for u in urls})
    results = await discovery._fetch_product_pages(crawler, urls, None)
    assert {u: r.html for u, r in results.items()} == {u: u for u in urls}


# ── Issue #143: non-coffee URL path filters ────────────────────────────────


def test_is_non_coffee_url_detects_teapots():
    assert discovery._is_non_coffee_url("https://example.sk/zaváralo/thermos") is True
    assert discovery._is_non_coffee_url("https://example.sk/termoska/classic") is True
    assert discovery._is_non_coffee_url("https://example.sk/príslušenstvo/filter") is True
    assert discovery._is_non_coffee_url("https://example.sk/accessories/mug") is True
    assert discovery._is_non_coffee_url("https://example.sk/gear/pump") is True


def test_is_non_coffee_url_detects_accessories():
    assert discovery._is_non_coffee_url("https://example.sk/kávovar/drip") is True
    assert discovery._is_non_coffee_url("https://example.sk/mlynok/ceramic") is True
    assert discovery._is_non_coffee_url("https://example.sk/kávovar/v4") is True
    assert discovery._is_non_coffee_url("https://example.sk/mlynky/burgr") is True


def test_is_non_coffee_url_detects_segment_match():
    # segment-based: "cajik" / "čaj" as path component
    assert discovery._is_non_coffee_url("https://example.sk/cajik/abc") is True
    assert discovery._is_non_coffee_url("https://example.sk/čaj/premium") is True
    assert discovery._is_non_coffee_url("https://example.sk/caj/blend") is True


def test_is_non_coffee_url_allows_coffee():
    assert discovery._is_non_coffee_url("https://example.sk/capsules/espresso") is False
    assert discovery._is_non_coffee_url("https://example.sk/brand/ethiopia-natural") is False
    assert discovery._is_non_coffee_url("https://example.sk/kava-espresso-roast") is False
    assert discovery._is_non_coffee_url("https://example.sk/drip-bag/brazil") is False


def test_is_non_coffee_url_no_false_positive_on_longer_segments():
    # A product slug containing "caj" or "cajik" as substring should NOT match
    # (segment matching only matches exact path segments)
    assert discovery._is_non_coffee_url("https://example.sk/some-cajik-product") is False
    assert discovery._is_non_coffee_url("https://example.sk/moje-caj-kava") is False


# --- extra listings, variant URLs, listing retry -----------------------------


@pytest.mark.asyncio
async def test_discover_product_urls_unions_extra_scrape_urls():
    crawler = FakeCrawler(
        {
            "https://x.sk/espresso/": listing_result(["https://x.sk/a/", "https://x.sk/b/"]),
            "https://x.sk/filter/": listing_result(["https://x.sk/b/", "https://x.sk/c/"]),
        }
    )
    roaster = _listing_roaster(extra_scrape_urls=["https://x.sk/filter/"])
    discovered, status = await discovery.discover_product_urls(crawler, roaster)
    assert status == "ok"
    assert discovered == {"https://x.sk/a/", "https://x.sk/b/", "https://x.sk/c/"}


@pytest.mark.asyncio
async def test_discover_product_urls_never_returns_the_roasters_own_listings():
    # Café Noir's listing states a name and a price, so it was read as a coffee.
    links = ["https://x.sk/espresso", "https://x.sk/filter/", "https://x.sk/drip/", "https://x.sk/a/"]
    crawler = FakeCrawler({url: listing_result(links) for url in ("https://x.sk/espresso/", "https://x.sk/filter/")})
    roaster = _listing_roaster(extra_scrape_urls=["https://x.sk/filter/"], roast_type_urls={"drip-bag": "https://x.sk/drip"})
    discovered, _ = await discovery.discover_product_urls(crawler, roaster)
    assert discovered == {"https://x.sk/a/"}


@pytest.mark.asyncio
@pytest.mark.parametrize("extra", [None, fake_result(html="<html><body>x</body></html>")])
async def test_discover_product_urls_partial_when_extra_listing_unreadable(extra, capsys):
    # Products only the broken listing links to are unseen, not delisted.
    responses = {"https://x.sk/espresso/": listing_result(["https://x.sk/a/"])}
    if extra is not None:
        responses["https://x.sk/filter/"] = extra
    roaster = _listing_roaster(extra_scrape_urls=["https://x.sk/filter/"])
    discovered, status = await discovery.discover_product_urls(FakeCrawler(responses), roaster)
    assert status == "partial"
    assert discovered == {"https://x.sk/a/"}
    assert "https://x.sk/filter/" in capsys.readouterr().out


class _FlakyCrawler:
    """Fails the first `failures` fetches with `error`, then serves a listing."""

    def __init__(self, error, failures=1, raises=False):
        self.error, self.failures, self.raises, self.calls = error, failures, raises, 0

    async def arun(self, url, config=None):
        self.calls += 1
        if self.calls > self.failures:
            return listing_result(["https://x.sk/a/"])
        if self.raises:
            raise RuntimeError(self.error)
        result = fake_result(success=False)
        result.error_message = self.error
        return result


@pytest.mark.asyncio
@pytest.mark.parametrize("raises", [False, True])
async def test_listing_fetch_retries_once_on_timeout(raises):
    crawler = _FlakyCrawler("Error: Request timed out: ", raises=raises)
    discovered, status = await discovery.discover_product_urls(crawler, _listing_roaster())
    assert (discovered, status, crawler.calls) == ({"https://x.sk/a/"}, "ok", 2)


@pytest.mark.asyncio
async def test_listing_fetch_gives_up_after_one_retry():
    crawler = _FlakyCrawler("Connection failed: refused", failures=5)
    assert await discovery.discover_product_urls(crawler, _listing_roaster()) == (None, "failed")
    assert crawler.calls == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error",
    [
        "HTTP request failed: HTTP 404: Unexpected status code",
        "HTTP request failed: HTTP 503: Unexpected status code",
        "Blocked by anti-bot protection: HTTP 403 with HTML content",
        "Blocked by anti-bot protection: Cloudflare JS challenge",
    ],
)
async def test_listing_fetch_never_retries_a_refusal(error):
    crawler = _FlakyCrawler(error)
    assert await discovery.discover_product_urls(crawler, _listing_roaster()) == (None, "failed")
    assert crawler.calls == 1


@pytest.mark.parametrize(
    "url",
    [
        "https://x.sk/action/Language/changeLanguage/",
        "https://x.sk/klient/zabudnute-heslo/",
        "https://x.sk/eshop/page/2/",
        "https://x.sk/en/pages/kontakty",
        "https://x.sk/wp-content/uploads/Reklamacia25.pdf",
    ],
)
def test_looks_like_product_link_rejects_platform_plumbing(url):
    assert not discovery.looks_like_product_link(url)


def test_collapse_prestashop_variants_keeps_stored_url():
    old = "https://x.sk/kava/17231-19852-flowertron.html"
    new = "https://x.sk/kava/17231-19853-flowertron.html"
    assert discovery.collapse_prestashop_variants({new}, [_ok_prior_entry(old)]) == {old}


def test_collapse_prestashop_variants_drops_stored_ids_when_the_shop_has_none_left():
    old, new = "https://x.sk/kava/424-383-janosik.html", "https://x.sk/kava/424-janosik.html"
    stored = [_ok_prior_entry(old)]
    assert discovery.collapse_prestashop_variants({new}, stored) == {new}
    # Another coffee still has one, so the stored URL may only be out of the listing.
    other = "https://x.sk/kava/5-20-kena.html"
    assert discovery.collapse_prestashop_variants({new, other}, stored) == {old, other}


def test_collapse_prestashop_variants_prefers_good_entry_over_not_a_product():
    good = "https://x.sk/kava/5-20-kena.html"
    junk = "https://x.sk/kava/5-10-kena.html"
    entries = [{"url": junk, "status": "not_a_product"}, _ok_prior_entry(good)]
    assert discovery.collapse_prestashop_variants({junk}, entries) == {good}


def test_collapse_prestashop_variants_dedupes_new_products_only_by_id_and_slug():
    urls = {
        "https://x.sk/kava/482-91-decaf.html",
        "https://x.sk/kava/482-decaf.html",
        "https://x.sk/kava/483-decaf.html",
        "https://x.sk/15-kava",
        "https://x.sk/produkt/kena/",
    }
    collapsed = discovery.collapse_prestashop_variants(urls, [])
    assert collapsed == urls - {"https://x.sk/kava/482-decaf.html"}


def test_stored_slashes_keeps_the_stored_url_of_a_known_coffee():
    old, new = "https://x.sk/p/7/kena/", "https://x.sk/p/7/kena"
    entries = [_ok_prior_entry(old), {"url": new, "status": "not_a_product"}]
    assert discovery.stored_slashes({new, "https://x.sk/p/8/peru"}, entries) == {old, "https://x.sk/p/8/peru"}
    both = [_ok_prior_entry(old), _ok_prior_entry(new)]
    assert discovery.stored_slashes({old, new}, both) == {old, new}


def test_the_scraper_says_who_it_is():
    assert "SlovakCoffeeMap" in discovery.USER_AGENT
    assert "https://slovakcoffeemap.info/" in discovery.USER_AGENT
    assert "Chrome" not in discovery.USER_AGENT


@pytest.mark.asyncio
async def test_politeness_wait_keeps_the_pace_a_shop_asks_for(monkeypatch):
    slept = []

    async def record(seconds):
        slept.append(seconds)

    monkeypatch.setattr(discovery.asyncio, "sleep", record)
    throttle = discovery.Throttle(pace=10, first=False)
    await discovery._politeness_wait(throttle)
    await discovery._politeness_wait(throttle, delay=discovery.DISCOVERY_POLITENESS_DELAY)
    await discovery._politeness_wait(discovery.Throttle(first=False))
    assert slept == [10, 10, discovery.POLITENESS_DELAY_SECONDS]


# --- "too many requests" (issue #222) ----------------------------------------


class RefusingCrawler:
    """Answers HTTP 429 the given number of times, then every page."""

    def __init__(self, refusals):
        self.refusals = refusals
        self.calls = []

    async def arun(self, url, config=None):
        self.calls.append(url)
        if len(self.calls) <= self.refusals:
            result = fake_result(success=False)
            result.error_message = f"HTTP request failed: HTTP 429: Unexpected status code for {url}"
            return result
        return fake_result(html=url)


@pytest.fixture
def slept(monkeypatch):
    seconds = []

    async def record(s):
        seconds.append(s)

    monkeypatch.setattr(discovery.asyncio, "sleep", record)
    return seconds


@pytest.mark.asyncio
async def test_a_refused_page_is_asked_for_again_after_a_wait_and_the_rest_slower(slept):
    crawler = RefusingCrawler(1)
    pages = await discovery._fetch_product_pages(crawler, ["a", "b"], discovery.Throttle())
    assert [p.html for p in pages.values()] == ["a", "b"]
    assert crawler.calls == ["a", "a", "b"]
    assert slept == [discovery.REFUSAL_WAIT_SECONDS, discovery.PACE_AFTER_REFUSAL_SECONDS]


@pytest.mark.asyncio
async def test_a_shop_that_keeps_refusing_is_left_alone(slept):
    crawler = RefusingCrawler(99)
    throttle = discovery.Throttle()
    pages = await discovery._fetch_product_pages(crawler, ["a", "b", "c"], throttle)
    assert not any(p and p.success for p in pages.values())
    assert list(pages) == ["a", "b", "c"]
    assert crawler.calls == ["a"] * (discovery.MAX_REFUSAL_WAITS + 1)
    assert slept == [discovery.REFUSAL_WAIT_SECONDS] * discovery.MAX_REFUSAL_WAITS
    # The listing pages share the same limit.
    assert await discovery._fetch_listing_page(crawler, "d", throttle) is None
    assert "d" not in crawler.calls


@pytest.mark.asyncio
async def test_a_refused_listing_is_read_after_a_wait(slept):
    result = await discovery._fetch_listing_page(RefusingCrawler(2), "a", discovery.Throttle())
    assert result.html == "a"


@pytest.mark.asyncio
async def test_other_http_errors_are_not_asked_again(slept):
    crawler = FakeCrawler({"a": fake_result(success=False)})
    crawler.responses["a"].error_message = "HTTP 403: Unexpected status code for a"
    await discovery._fetch_product_pages(crawler, ["a"], discovery.Throttle())
    assert crawler.calls == ["a"]
    assert slept == []


def test_only_a_shop_with_a_sizes_selector_gets_its_sizes_clicked():
    assert discovery.product_page_config({"selectors": {"price": ".p"}}) is discovery.FETCH_CONFIG
    config = discovery.product_page_config({"selectors": {"price": ".p", "weight": ".w", "sizes": ".s button"}})
    assert config.prefetch and '".s button"' in config.js_code


@pytest.mark.asyncio
async def test_product_pages_are_fetched_with_the_given_config():
    configs = []

    class Crawler(FakeCrawler):
        async def arun(self, url, config=None):
            configs.append(config)
            return await super().arun(url, config)

    config = discovery.product_page_config({"selectors": {"sizes": "button"}})
    await discovery._fetch_product_pages(Crawler({"a": fake_result()}), ["a"], None, config)
    assert configs == [config]


def test_every_fetch_goes_through_the_throttle():
    """crawl4ai's arun_many() skips it, and returns pages in another order."""
    files = [f for f in Path(__file__).parent.glob("*.py") if f != Path(__file__)]
    assert [f.name for f in files if ".arun_many(" in f.read_text()] == []
