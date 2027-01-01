"""Tests for scrape.py: processing one roaster, and the run over all of them. No network."""

import asyncio
import contextlib
import math
import re
import sys

import pytest
import yaml

import discovery
import reporting
import scrape
import storage
from conftest import LONG_TEXT, FakeCrawler, _ok_prior_entry, fake_result, listing_result

# Captured before anything ever monkeypatches it. `scrape.asyncio` is the
# very same module object as this `asyncio` import (module identity, not a
# separate copy) — the autouse `_no_real_politeness_sleep` fixture in
# conftest.py patches `asyncio.sleep` globally, so any later `asyncio.sleep`
# lookup (including from this test file itself) would otherwise also see
# the stub, not the real function, making it impossible to restore real
# sleep()-based yielding within a single test.
_REAL_ASYNCIO_SLEEP = asyncio.sleep


def coffee_page(name="Rwanda Kigali", price="9.00", facts="Praženie: espresso"):
    """A product page the extraction rules read in full."""
    return fake_result(
        html=f'<html><head><title>{name}</title><meta property="product:price:amount" content="{price}"></head>'
        f"<body><h1>{name}</h1><p>{facts}</p><p>Balenie: 250 g</p><p>{'x' * 200}</p></body></html>"
    )


# --- process_roaster (async, offline via FakeCrawler) ------------------------


ROASTER = {"name": "Test Roastery", "slug": "test-roastery", "url": "https://x.sk/", "scrape_url": "https://x.sk/"}


@pytest.mark.asyncio
async def test_process_roaster_uses_roast_type_hint_when_page_never_states_it():
    # Site never states roast_type on the product page itself — only the
    # discovery category ("espresso/") it's linked from reveals it.
    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/rwanda/"]),
            "https://x.sk/rwanda/": coffee_page(),
            "https://x.sk/espresso/": fake_result(
                html=LONG_TEXT,
                links={"internal": [{"href": "https://x.sk/rwanda/", "text": "Rwanda"}]},
                url="https://x.sk/espresso/",
            ),
        }
    )
    roaster = dict(ROASTER, roast_type_urls={"espresso": "https://x.sk/espresso/"})

    entries, status = await scrape.process_roaster(crawler, roaster, [], "2026-07-04")
    assert status == "ok"
    assert entries[0]["roast_type"] == "espresso"
    assert entries[0]["status"] == "ok"


@pytest.mark.asyncio
async def test_process_roaster_removes_delisted_product():
    # This run discovers a different, still-live product — "old-coffee" is
    # genuinely gone, not just a suspicious zero-link crawl.
    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/still-here/"]),
            "https://x.sk/still-here/": coffee_page(),
        }
    )

    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "ok"
    assert [e["url"] for e in entries] == ["https://x.sk/still-here/"]


@pytest.mark.asyncio
@pytest.mark.parametrize("listing_ok", [True, False])
async def test_process_roaster_purges_non_coffee_priors(listing_ok):
    url = "https://x.sk/choc/"
    pages = {"https://x.sk/": fake_result(success=False)}
    if listing_ok:
        pages = {
            "https://x.sk/": listing_result([url]),
            url: coffee_page("Horúca čokoláda"),
        }
    prior = {
        "name": "Horúca čokoláda", "url": url, "status": "ok", "last_seen": "2026-07-01",
        "packaging": [{"weight_g": 250, "price": 5.0}],
    }
    entries, _ = await scrape.process_roaster(
        FakeCrawler(pages), ROASTER, [prior, dict(prior)], "2026-12-24"
    )
    assert [e["status"] for e in entries] == ["not_a_product"]
    assert entries[0]["url"] == url


# --- mass-delisting guard (issue #39) -----------------------------------------


def _single_product_crawler():
    return FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/new-one/"]),
            "https://x.sk/new-one/": coffee_page(),
        }
    )


@pytest.mark.asyncio
async def test_process_roaster_mass_delist_guard_preserves_entries_and_reports_suspect(capsys):
    # A clean-looking discovery that would drop 4 of 4 known-good products
    # in one run is a suspected site redesign, not a real wipeout — priors
    # must survive untouched and the roaster must report "suspect".
    existing = [_ok_prior_entry(f"https://x.sk/old-{i}/", f"Old {i}") for i in range(4)]

    entries, status = await scrape.process_roaster(
        _single_product_crawler(), ROASTER, existing, "2026-07-04"
    )
    assert status == "suspect"
    assert "suspect" in reporting.ROASTER_STATUS_NOTES  # warns in summary/annotations
    urls = {e["url"] for e in entries}
    assert urls == {f"https://x.sk/old-{i}/" for i in range(4)} | {"https://x.sk/new-one/"}
    # preserved exactly like a partial run: untouched, last_seen frozen
    for e in entries:
        if e["url"] != "https://x.sk/new-one/":
            assert e["last_seen"] == "2026-07-01"
    assert "would drop 4 of 4 known products" in capsys.readouterr().out


@pytest.mark.asyncio
async def test_process_roaster_knows_its_coffees_when_links_lose_their_slash():
    # Idylika, 2026-12-29: every link lost its "/", which read as 36 of 36 coffees gone.
    roaster = dict(ROASTER, roast_type_urls={"filter": "https://x.sk/filter"})
    links = [f"https://x.sk/c-{i}" for i in range(4)]
    pages = {"https://x.sk/": listing_result(links), "https://x.sk/filter": listing_result(links)}
    pages |= {f"{link}/": coffee_page(facts="Krajina: Rwanda") for link in links}
    existing = [_ok_prior_entry(f"{link}/") for link in links]
    existing += [{"url": link, "status": "not_a_product", "last_seen": "2026-07-01"} for link in links]

    entries, status = await scrape.process_roaster(FakeCrawler(pages), roaster, existing, "2026-07-04")
    assert status == "ok"
    assert sorted(e["url"] for e in entries) == [f"{link}/" for link in links]
    assert {(e["last_seen"], e["roast_type"]) for e in entries} == {("2026-07-04", "filter")}


@pytest.mark.asyncio
async def test_process_roaster_mass_delist_guard_ignores_not_a_product_drops():
    # Tightening the discovery filter (issue #37) legitimately drops
    # hundreds of not_a_product entries at once — that must NOT trip the
    # guard; only ok/incomplete priors count as "known products".
    existing = [
        {
            "url": f"https://x.sk/kategoria-{i}/",
            "status": "not_a_product",
            "last_seen": "2026-07-01",
        }
        for i in range(6)
    ]

    entries, status = await scrape.process_roaster(
        _single_product_crawler(), ROASTER, existing, "2026-07-04"
    )
    assert status == "ok"
    assert [e["url"] for e in entries] == ["https://x.sk/new-one/"]  # noise really dropped


@pytest.mark.asyncio
async def test_process_roaster_mass_delist_guard_floor_lets_small_real_delistings_through():
    # 2 of 3 products delisted clears the fraction but not the
    # MASS_DELIST_GUARD_MIN_DROPPED floor — a tiny catalogue shrinking is
    # ordinary churn, and the drop must go through as a plain "ok" run.
    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/keeper/"]),
            "https://x.sk/keeper/": coffee_page(),
        }
    )
    keeper = _ok_prior_entry("https://x.sk/keeper/", "Keeper")
    existing = [
        keeper,
        _ok_prior_entry("https://x.sk/old-1/", "Old 1"),
        _ok_prior_entry("https://x.sk/old-2/", "Old 2"),
    ]

    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "ok"
    assert [e["url"] for e in entries] == ["https://x.sk/keeper/"]


@pytest.mark.asyncio
async def test_process_roaster_variant_id_change_is_not_a_delisting():
    prior = [_ok_prior_entry(f"https://x.sk/kava/{i}-1-c{i}.html") for i in range(4)]
    urls = [f"https://x.sk/kava/{i}-2-c{i}.html" for i in range(4)]
    crawler = FakeCrawler({"https://x.sk/": listing_result(urls)})
    kept, status = await scrape.process_roaster(crawler, ROASTER, prior, "2026-07-04")
    assert status == "partial"  # not "suspect"; the fake shop serves no product page
    assert {e["url"] for e in kept} == {e["url"] for e in prior}


@pytest.mark.asyncio
async def test_accept_delist_before_drops_only_entries_last_seen_before_it():
    prior = [_ok_prior_entry(f"https://x.sk/old-{i}/") for i in range(4)]
    roaster = dict(ROASTER, accept_delist_before="2026-07-02")
    kept, status = await scrape.process_roaster(
        _single_product_crawler(), roaster, prior, "2026-07-04"
    )
    assert status == "ok"
    assert [e["url"] for e in kept] == ["https://x.sk/new-one/"]

    # Seen on or after the date: the guard still protects them.
    roaster = dict(ROASTER, accept_delist_before="2026-07-01")
    kept, status = await scrape.process_roaster(
        _single_product_crawler(), roaster, prior, "2026-07-04"
    )
    assert status == "suspect"
    assert len(kept) == 5


# --- politeness delay (issue #27) --------------------------------------------


@pytest.mark.asyncio
async def test_process_roaster_delays_between_same_domain_fetches_but_not_the_first(monkeypatch):
    # One listing fetch + two product fetches = 3 same-domain fetches for
    # this roaster -> exactly 2 politeness sleeps, never before the very
    # first fetch.
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(scrape.asyncio, "sleep", recording_sleep)

    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/rwanda/", "https://x.sk/kenya/"]),
            "https://x.sk/rwanda/": coffee_page(),
            "https://x.sk/kenya/": coffee_page(),
        }
    )

    entries, status = await scrape.process_roaster(crawler, ROASTER, [], "2026-07-04")
    assert status == "ok"
    assert len(entries) == 2
    assert sleep_calls == [discovery.POLITENESS_DELAY_SECONDS, discovery.POLITENESS_DELAY_SECONDS]


@pytest.mark.asyncio
async def test_process_roaster_shares_throttle_across_discovery_hints_and_products(monkeypatch):
    # A roast_type_urls-configured roaster fetches: the main listing, the
    # "espresso" hint category listing, and one product page -> 3 total
    # same-domain fetches -> 2 politeness sleeps. Confirms the throttle
    # flows through discover_product_urls AND discover_roast_type_hints,
    # not just the per-product loop.
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(scrape.asyncio, "sleep", recording_sleep)

    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/rwanda/"]),
            "https://x.sk/rwanda/": coffee_page(),
            "https://x.sk/espresso/": fake_result(
                html=LONG_TEXT,
                links={"internal": [{"href": "https://x.sk/rwanda/", "text": "Rwanda"}]},
                url="https://x.sk/espresso/",
            ),
        }
    )
    roaster = dict(ROASTER, roast_type_urls={"espresso": "https://x.sk/espresso/"})

    entries, status = await scrape.process_roaster(crawler, roaster, [], "2026-07-04")
    assert status == "ok"
    assert len(sleep_calls) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("served, expected", [(1, "partial"), (2, "ok"), (4, "ok")])
async def test_process_roaster_is_partial_when_most_product_pages_are_unread(served, expected):
    # Coffia read "ok" with 1 coffee while 11 of its 12 pages were refused (issue #222).
    urls = [f"https://x.sk/kava-{i}/" for i in range(4)]
    crawler = FakeCrawler({"https://x.sk/": listing_result(urls), **{u: coffee_page() for u in urls[:served]}})
    prior = [_ok_prior_entry(u) for u in [*urls, "https://x.sk/gone/"]]
    kept, status = await scrape.process_roaster(crawler, ROASTER, prior, "2026-07-04")
    assert status == expected
    # Unread coffees stay; the listing was read, so a coffee missing from it is gone.
    assert {e["url"] for e in kept} == set(urls)


# --- process_roaster "partial" discovery (issue #22) --------------------------


@pytest.mark.asyncio
async def test_process_roaster_partial_mid_pagination_failure_preserves_undiscovered_entries():
    # Page 1 discovers "still-here" and links to page 2, whose fetch fails
    # outright (a transient timeout) rather than pagination naturally
    # ending. "old-coffee" is prior data for a URL that was never
    # rediscovered this run (it might well live on the unreached page 2) —
    # it must be preserved, not treated as delisted, and the roaster status
    # must be "partial", not "ok".
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + LONG_TEXT,
        links={"internal": [{"href": "https://x.sk/still-here/", "text": "Coffee"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": page1,  # page 2 deliberately absent -> fetch fails
            "https://x.sk/still-here/": coffee_page(),
        }
    )
    roaster = dict(ROASTER, scrape_url="https://x.sk/shop")
    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(crawler, roaster, existing, "2026-07-04")
    assert status == "partial"
    urls = {e["url"] for e in entries}
    assert urls == {"https://x.sk/old-coffee/", "https://x.sk/still-here/"}
    old = next(e for e in entries if e["url"] == "https://x.sk/old-coffee/")
    # Untouched: last_seen doesn't advance and the stored hash isn't
    # disturbed, so a later successful run still re-extracts it if the page
    # actually changed rather than treating it as freshly confirmed.
    assert old["last_seen"] == "2026-07-01"


@pytest.mark.asyncio
async def test_process_roaster_max_pages_cap_reports_partial_and_preserves_entries():
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + LONG_TEXT,
        links={"internal": [{"href": "https://x.sk/still-here/", "text": "Coffee"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html='<a rel="next" href="/shop?page=3">Next</a>' + LONG_TEXT,  # page 3 never fetched: capped
        links={"internal": []},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": page1,
            "https://x.sk/shop?page=2": page2,
            "https://x.sk/still-here/": coffee_page(),
        }
    )
    roaster = dict(ROASTER, scrape_url="https://x.sk/shop")
    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",  # would only ever appear on the unreached page 3
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(
        crawler, roaster, existing, "2026-07-04", max_pages=2
    )
    assert status == "partial"
    urls = {e["url"] for e in entries}
    assert urls == {"https://x.sk/old-coffee/", "https://x.sk/still-here/"}


@pytest.mark.asyncio
async def test_process_roaster_full_natural_pagination_still_drops_delisted_and_reports_ok():
    # Regression guard: pagination that runs across multiple pages but
    # completes naturally (no cap, no mid-run failure) must keep behaving
    # exactly as before "partial" was introduced — genuinely-delisted priors
    # are dropped and the status stays "ok", not "partial".
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + LONG_TEXT,
        links={"internal": [{"href": "https://x.sk/still-here/", "text": "Coffee"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html=LONG_TEXT,  # no further next link -> natural end
        links={"internal": [{"href": "https://x.sk/also-here/", "text": "Coffee"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": page1,
            "https://x.sk/shop?page=2": page2,
            "https://x.sk/still-here/": coffee_page(),
            "https://x.sk/also-here/": coffee_page(),
        }
    )
    roaster = dict(ROASTER, scrape_url="https://x.sk/shop")
    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(crawler, roaster, existing, "2026-07-04")
    assert status == "ok"
    assert {e["url"] for e in entries} == {"https://x.sk/still-here/", "https://x.sk/also-here/"}


@pytest.mark.asyncio
async def test_process_roaster_keeps_existing_entries_on_listing_failure():
    crawler = FakeCrawler({})  # listing fetch fails
    existing = [{"name": "Old Coffee", "url": "https://x.sk/old-coffee/"}]
    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "failed"
    assert entries == existing


@pytest.mark.asyncio
async def test_process_roaster_zero_discovered_with_existing_is_needs_js_not_wipeout():
    crawler = FakeCrawler({"https://x.sk/": listing_result([])})
    existing = [{"name": "Old Coffee", "url": "https://x.sk/old-coffee/"}]
    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "needs_js"
    assert entries == existing


# --- run() (checkpointing / per-roaster error isolation, issue #23) ---------


class FakeWebCrawler:
    """Duck-typed async-context-manager stand-in for crawl4ai's AsyncWebCrawler.

    run() only ever awaits `__aenter__`/`__aexit__` on it (via
    AsyncExitStack) before handing it to process_roaster — which is itself
    monkeypatched in these tests — so no arun()/network behavior is needed.
    """

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False


def three_roasters():
    return [
        {"name": "Roaster One", "slug": "roaster-one", "url": "https://a.sk/", "scrape_url": "https://a.sk/", "metadata": {"city": "Bratislava"}},
        {"name": "Roaster Two", "slug": "roaster-two", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
        {"name": "Roaster Three", "slug": "roaster-three", "url": "https://c.sk/", "scrape_url": "https://c.sk/", "metadata": {"city": "Bratislava"}},
    ]


def write_roasters_yaml(path, roasters):
    path.write_text(yaml.safe_dump({"roasters": roasters}))


@pytest.mark.asyncio
async def test_run_asks_only_a_roaster_with_a_language_for_it(monkeypatch, tmp_path):
    roasters = three_roasters()
    roasters[1]["language"] = "sk"
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    headers = {}

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        headers[roaster["slug"]] = crawler.crawler_strategy.browser_config.headers
        return [], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)
    await scrape.run(roasters_path=roasters_path, products_path=tmp_path / "products.yaml", status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    plain = {"User-Agent": discovery.USER_AGENT}
    assert headers == {"roaster-one": plain, "roaster-two": plain | {"Accept-Language": "sk"}, "roaster-three": plain}


@pytest.mark.asyncio
async def test_run_checkpoints_save_products_after_each_roaster(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    save_calls = []
    real_save_products = storage.save_products

    def spy_save_products(products, path=storage.PRODUCTS_PATH):
        save_calls.append(len(products))
        return real_save_products(products, path)

    monkeypatch.setattr(scrape, "save_products", spy_save_products)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    # One checkpoint save per roaster, not just one at the very end — and
    # each successive checkpoint has one more roaster's worth of data than
    # the last, confirming it isn't just called 3 times with the same
    # (fully-built) dict.
    assert len(save_calls) == len(roasters)
    assert save_calls == [1, 2, 3]

    on_disk = storage.load_products(products_path)
    assert set(on_disk.keys()) == {"roaster-one", "roaster-two", "roaster-three"}


@pytest.mark.asyncio
async def test_run_isolates_roaster_exception_and_continues(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        if roaster["slug"] == "roaster-two":
            raise ValueError("boom: simulated bug processing roaster two")
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    # Should not raise — the exception on roaster-two must be caught and
    # isolated, letting roaster-three still be processed.
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    on_disk = storage.load_products(products_path)
    assert on_disk["roaster-one"] == [{"name": "Roaster One", "url": "https://a.sk/p"}]
    # roaster-two blew up before producing any entries — no data invented,
    # existing (empty, first-run) entries preserved as-is.
    assert on_disk["roaster-two"] == []
    assert on_disk["roaster-three"] == [{"name": "Roaster Three", "url": "https://c.sk/p"}]


@pytest.mark.asyncio
async def test_run_records_failed_status_for_roaster_that_raised(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        if roaster["slug"] == "roaster-two":
            raise RuntimeError("simulated failure")
        return [], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    out = capsys.readouterr().out
    assert "Roaster One: ok" in out
    assert "Roaster Two: failed" in out
    assert "Roaster Three: ok" in out
    # issue #38: every summary line carries the roaster's own processing
    # duration so a run creeping toward the job timeout shows which
    # roasters to look at.
    assert re.search(r"Roaster One: ok \(\d+s, \d+ products\)", out)
    assert re.search(r"Roaster Two: failed \(\d+s, \d+ products\)", out)


@pytest.mark.asyncio
async def test_run_preserves_prior_roaster_entries_when_it_later_raises(monkeypatch, tmp_path):
    # A roaster that previously had good data, and this run's process_roaster
    # call blows up before returning anything: the crash must not wipe out
    # that roaster's existing products.yaml entries.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Roaster Two", "slug": "roaster-two", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    prior_entry = {
        "name": "Old Coffee",
        "url": "https://b.sk/old-coffee/",
        "origin": "Rwanda",
        "process": None,
        "roast_type": "filter",
        "status": "ok",
        "last_seen": "2026-07-01",
        "packaging": [{"weight_g": 250, "price": 12.5}],
    }
    storage.save_products({"roaster-two": [prior_entry]}, products_path)

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        raise ValueError("boom")

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    on_disk = storage.load_products(products_path)
    assert on_disk["roaster-two"] == [prior_entry]


@pytest.mark.asyncio
async def test_run_checkpointing_survives_later_fatal_crash(monkeypatch, tmp_path):
    # Simulates a genuinely-fatal crash that happens OUTSIDE the per-roaster
    # try/except (e.g. a disk error in save_products itself) partway through
    # the run — the whole point of per-roaster checkpointing (issue #23) is
    # that the roasters processed before the crash are already durably on
    # disk, not just held in memory.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    real_save_products = storage.save_products
    call_count = {"n": 0}

    def crashing_save_products(products, path=storage.PRODUCTS_PATH):
        call_count["n"] += 1
        if call_count["n"] == 3:
            raise OSError("simulated disk failure on the third checkpoint")
        return real_save_products(products, path)

    monkeypatch.setattr(scrape, "save_products", crashing_save_products)

    with pytest.raises(OSError):
        await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    # The crash happened on the 3rd checkpoint write, so the 2nd checkpoint
    # (roaster-one + roaster-two) already made it to disk before the crash.
    on_disk = storage.load_products(products_path)
    assert set(on_disk.keys()) == {"roaster-one", "roaster-two"}


# --- run() cross-roaster concurrency (issue #27) -----------------------------


@pytest.mark.asyncio
async def test_run_processes_roasters_concurrently_not_sequentially(monkeypatch, tmp_path):
    # Give each fake process_roaster a real await point (like a genuine
    # network fetch would be) so the event loop actually gets a chance to
    # interleave them. A strictly sequential run() would produce
    # start/end/start/end/start/end; true concurrency produces every
    # "start" before any "end" (all 3 roasters overlap).
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # This test needs asyncio.sleep(0) to genuinely yield control (to prove
    # real interleaving) — undo the autouse fixture's no-op stub, which
    # would otherwise also swallow this explicit sleep(0) since it patches
    # the same shared asyncio module object that `import asyncio` above
    # refers to. process_roaster itself is fully replaced by the fake
    # below, so no *real* politeness delay is at risk of firing here.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    events = []
    in_flight = {"current": 0, "peak": 0}

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        events.append(("start", roaster["slug"]))
        in_flight["current"] += 1
        in_flight["peak"] = max(in_flight["peak"], in_flight["current"])
        await asyncio.sleep(0)  # yields control, standing in for real network I/O
        in_flight["current"] -= 1
        events.append(("end", roaster["slug"]))
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    starts = [i for i, (kind, _) in enumerate(events) if kind == "start"]
    ends = [i for i, (kind, _) in enumerate(events) if kind == "end"]
    assert len(starts) == len(ends) == 3
    assert max(starts) < min(ends), f"expected all starts before any end, got {events}"
    assert in_flight["peak"] >= 2  # genuinely overlapped, not one-at-a-time

    # Checkpointing still lands every roaster's data correctly under
    # concurrency, whatever order they actually completed in.
    on_disk = storage.load_products(products_path)
    assert on_disk == {
        "roaster-one": [{"name": "Roaster One", "url": "https://a.sk/p"}],
        "roaster-two": [{"name": "Roaster Two", "url": "https://b.sk/p"}],
        "roaster-three": [{"name": "Roaster Three", "url": "https://c.sk/p"}],
    }


@pytest.mark.asyncio
async def test_run_times_out_a_stuck_roaster_and_keeps_its_entries(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    monkeypatch.setattr(scrape, "ROASTER_TIMEOUT_SECONDS", 0.05)
    roasters = [
        {"name": n, "slug": n, "url": f"https://{n}.sk/", "scrape_url": f"https://{n}.sk/", "metadata": {"city": "Bratislava"}}
        for n in ("stuck", "fine")
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    prior = {"url": "https://stuck.sk/a", "status": "not_a_product", "last_seen": "2026-07-01", "page_hash": "h"}
    storage.save_products({"stuck": [prior]}, products_path)
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        if roaster["slug"] == "stuck":
            await asyncio.Event().wait()
        return [], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")

    statuses = storage.load_scrape_status(status_path)
    assert (statuses["stuck"]["status"], statuses["fine"]["status"]) == ("failed", "ok")
    assert storage.load_products(products_path)["stuck"] == [prior]


@pytest.mark.asyncio
async def test_run_tries_again_only_roasters_that_failed_before_their_time_was_up(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    monkeypatch.setattr(scrape, "ROASTER_TIMEOUT_SECONDS", 0.05)
    roasters = [
        {"name": n, "slug": n, "url": f"https://{n}.sk/", "scrape_url": f"https://{n}.sk/", "metadata": {"city": "Bratislava"}}
        for n in ("stuck", "refused")
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    status_path = tmp_path / "scrape_status.yaml"
    tries = []

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        tries.append(roaster["slug"])
        if roaster["slug"] == "stuck":
            await asyncio.Event().wait()
        return existing_entries, "failed"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=tmp_path / "products.yaml", status_path=status_path, history_path=tmp_path / "price_history.csv")

    assert sorted(tries) == ["refused", "refused", "stuck"]
    statuses = storage.load_scrape_status(status_path)
    assert (statuses["stuck"]["status"], statuses["refused"]["status"]) == ("failed", "failed")


@pytest.mark.asyncio
async def test_run_respects_cross_roaster_concurrency_limit(monkeypatch, tmp_path):
    # More roasters than CROSS_ROASTER_CONCURRENCY — peak concurrent
    # in-flight processing must never exceed the semaphore's limit.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # See test_run_processes_roasters_concurrently_not_sequentially: restore
    # real asyncio.sleep so this test's own sleep(0) actually yields.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = [
        {"name": f"Roaster {i}", "slug": f"roaster-{i}", "url": f"https://r{i}.sk/", "scrape_url": f"https://r{i}.sk/", "metadata": {"city": "Bratislava"}}
        for i in range(scrape.CROSS_ROASTER_CONCURRENCY * 2)
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    in_flight = {"current": 0, "peak": 0}

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        in_flight["current"] += 1
        in_flight["peak"] = max(in_flight["peak"], in_flight["current"])
        await asyncio.sleep(0)
        in_flight["current"] -= 1
        return [], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    assert in_flight["peak"] == scrape.CROSS_ROASTER_CONCURRENCY


@pytest.mark.asyncio
async def test_run_isolates_roaster_exception_under_real_concurrency(monkeypatch, tmp_path):
    # Same guarantee as test_run_isolates_roaster_exception_and_continues,
    # but with a real await point in each fake process_roaster so the
    # roasters genuinely overlap — a raise inside one concurrently-running
    # task must not cancel or otherwise disturb the others.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # See test_run_processes_roasters_concurrently_not_sequentially: restore
    # real asyncio.sleep so this test's own sleep(0) actually yields.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        await asyncio.sleep(0)
        if roaster["slug"] == "roaster-two":
            raise ValueError("boom: simulated bug processing roaster two")
        await asyncio.sleep(0)
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    # Should not raise — the exception on roaster-two must be caught and
    # isolated, letting roaster-one and roaster-three still complete.
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    on_disk = storage.load_products(products_path)
    assert on_disk["roaster-one"] == [{"name": "Roaster One", "url": "https://a.sk/p"}]
    assert on_disk["roaster-two"] == []
    assert on_disk["roaster-three"] == [{"name": "Roaster Three", "url": "https://c.sk/p"}]


@pytest.mark.asyncio
async def test_run_checkpoint_lock_serializes_concurrent_saves(monkeypatch, tmp_path):
    # Every roaster's checkpoint save dumps the WHOLE products dict —
    # instrument save_products to detect any overlap between two
    # concurrent calls (which would indicate a torn/interleaved write).
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # See test_run_processes_roasters_concurrently_not_sequentially: restore
    # real asyncio.sleep so this test's own sleep(0) actually yields.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        await asyncio.sleep(0)
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    real_save_products = storage.save_products
    concurrent_calls = {"active": 0, "max_overlap": 0}

    def instrumented_save_products(products, path=storage.PRODUCTS_PATH):
        concurrent_calls["active"] += 1
        concurrent_calls["max_overlap"] = max(concurrent_calls["max_overlap"], concurrent_calls["active"])
        try:
            return real_save_products(products, path)
        finally:
            concurrent_calls["active"] -= 1

    monkeypatch.setattr(scrape, "save_products", instrumented_save_products)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    assert concurrent_calls["max_overlap"] == 1
    on_disk = storage.load_products(products_path)
    assert set(on_disk.keys()) == {"roaster-one", "roaster-two", "roaster-three"}


# --- run() integration: scrape_status.yaml persisted end-to-end -------------


@pytest.mark.asyncio
async def test_run_persists_scrape_status_with_consecutive_non_ok_tracking(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Broken Roaster", "slug": "broken-roaster", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
        {"name": "Good Roaster", "slug": "good-roaster", "url": "https://g.sk/", "scrape_url": "https://g.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        if roaster["slug"] == "broken-roaster":
            return existing_entries, "failed"
        return [{"name": roaster["name"], "url": roaster["url"] + "p", "last_seen": today}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    # Run 1: broken-roaster fails for the first time.
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = storage.load_scrape_status(status_path)
    assert records["broken-roaster"]["status"] == "failed"
    assert records["broken-roaster"]["consecutive_non_ok"] == 1
    assert records["good-roaster"]["status"] == "ok"
    assert records["good-roaster"]["consecutive_non_ok"] == 0

    # Run 2: broken-roaster fails again — streak must climb to 2. Recreate
    # products.yaml's roaster entry so the second run starts from what the
    # first run actually persisted (mirrors a real second cron run).
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = storage.load_scrape_status(status_path)
    assert records["broken-roaster"]["consecutive_non_ok"] == 2
    assert records["good-roaster"]["consecutive_non_ok"] == 0


@pytest.mark.asyncio
async def test_run_resets_consecutive_non_ok_when_roaster_recovers(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Flaky Roaster", "slug": "flaky-roaster", "url": "https://f.sk/", "scrape_url": "https://f.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    call_count = {"n": 0}

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        call_count["n"] += 1
        if call_count["n"] <= 2:  # both tries of the first run
            return existing_entries, "failed"
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = storage.load_scrape_status(status_path)
    assert records["flaky-roaster"]["consecutive_non_ok"] == 1

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = storage.load_scrape_status(status_path)
    assert records["flaky-roaster"]["status"] == "ok"
    assert records["flaky-roaster"]["consecutive_non_ok"] == 0


@pytest.mark.asyncio
async def test_run_emits_warning_and_writes_step_summary_for_non_ok_roaster(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "step_summary.md"))
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Broken Roaster", "slug": "broken-roaster", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        return existing_entries, "failed"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")

    out = capsys.readouterr().out
    assert "::warning::Roaster 'Broken Roaster' has status 'failed'" in out

    summary_path = tmp_path / "step_summary.md"
    assert summary_path.exists()
    assert "Broken Roaster" in summary_path.read_text()


@pytest.mark.asyncio
async def test_run_escalates_after_three_consecutive_non_ok_runs(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Broken Roaster", "slug": "broken-roaster", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        return existing_entries, "failed"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    for _ in range(3):
        await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")

    out = capsys.readouterr().out
    assert "::error::Roaster 'Broken Roaster' has been non-ok for 3 consecutive runs" in out


@pytest.mark.asyncio
@pytest.mark.parametrize("only, reported", [
    ("Tried", ["Tried Roaster"]),
    (None, ["Other Roaster", "Tried Roaster"]),
])
async def test_a_trial_reports_long_failures_only_of_the_roasters_it_read(monkeypatch, tmp_path, capsys, only, reported):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, [
        {"name": f"{n} Roaster", "slug": f"{n.lower()}-roaster", "url": f"https://{n.lower()}.sk/", "scrape_url": f"https://{n.lower()}.sk/", "metadata": {"city": "Bratislava"}}
        for n in ("Tried", "Other")
    ])
    status_path = tmp_path / "scrape_status.yaml"
    storage.save_scrape_status({
        f"{n.lower()}-roaster": {"name": f"{n} Roaster", "status": "failed", "last_run": "2026-07-06", "consecutive_non_ok": 4, "product_count": 0, "product_urls": []}
        for n in ("Tried", "Other")
    }, status_path)

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        return existing_entries, "failed"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(only=only, roasters_path=roasters_path, products_path=tmp_path / "products.yaml", status_path=status_path, history_path=tmp_path / "price_history.csv")

    errors = [line for line in capsys.readouterr().out.splitlines() if line.startswith("::error::")]
    assert [line.split("'")[1] for line in errors] == reported


@pytest.mark.asyncio
async def test_run_appends_price_history_for_ok_products(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Roaster A", "slug": "roaster-a", "url": "https://a.sk/", "scrape_url": "https://a.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    history_path = tmp_path / "price_history.csv"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=discovery.MAX_PAGES):
        return [
            {
                "name": "Rwanda",
                "url": "https://a.sk/rwanda/",
                "status": "ok",
                "last_seen": today,
                "packaging": [{"weight_g": 250, "price": 12.5}],
            }
        ], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=tmp_path / "products.yaml", status_path=tmp_path / "scrape_status.yaml", history_path=history_path)
    lines = history_path.read_text().splitlines()
    assert len(lines) == 2  # header + one observation

    # identical second run appends nothing
    await scrape.run(roasters_path=roasters_path, products_path=tmp_path / "products.yaml", status_path=tmp_path / "scrape_status.yaml", history_path=history_path)
    assert len(history_path.read_text().splitlines()) == 2


# --- the daily workflow ------------------------------------------------------


WORKFLOW = yaml.safe_load((storage.ROOT / ".github/workflows/scrape.yml").read_text())["jobs"]["scrape"]


def test_every_roaster_can_use_its_whole_time_within_the_workflow_limit():
    batches = math.ceil(len(storage.load_roasters()) / scrape.CROSS_ROASTER_CONCURRENCY)
    other_steps = 15 * 60
    assert batches * scrape.ROASTER_TIMEOUT_SECONDS + other_steps <= WORKFLOW["timeout-minutes"] * 60


def test_the_real_data_changes_only_when_asked_to(monkeypatch, capsys):
    monkeypatch.setattr(scrape, "run", None)  # reaching it would be a TypeError, not the exit below
    monkeypatch.setattr(sys, "argv", ["scrape.py", "--only", "x"])
    with pytest.raises(SystemExit):
        scrape.main()
    assert "--data-dir" in capsys.readouterr().err


@pytest.mark.parametrize("only, status, shown, fails", [
    (["--only", "Quickborn"], "ok", True, False),
    (["--only", "Quickborn"], "partial", True, True),
    (["--only", "Quickborn"], "failed", False, True),  # nothing was read, so the entries are the stored ones
    (["--only", "No such roaster"], "ok", False, True),
    ([], "ok", False, False),
    ([], "failed", False, False),
])
def test_only_a_trial_of_chosen_roasters_shows_what_it_read_and_fails(monkeypatch, tmp_path, capsys, only, status, shown, fails):
    async def fake_process_roaster(crawler, roaster, existing_entries, today):
        return [{"url": "https://x.sk/mug/", "status": "not_a_product", "last_seen": today}], status

    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)
    for path in (storage.PRODUCTS_PATH, storage.STATUS_PATH, storage.HISTORY_PATH):
        (tmp_path / path.name).touch()  # so that the real data isn't copied
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    monkeypatch.setattr(scrape, "SECOND_TRY_DELAY_SECONDS", 0)
    monkeypatch.setattr(sys, "argv", ["scrape.py", "--data-dir", str(tmp_path), *only])
    with pytest.raises(SystemExit) if fails else contextlib.nullcontext():
        scrape.main()
    assert ("Not a product: 1" in capsys.readouterr().out) == shown
    assert ("Not a product: 1\n```\n" in summary_path.read_text()) == shown


def test_the_workflow_asks_to_change_the_real_data():
    assert any("scrape.py --write" in step.get("run", "") for step in WORKFLOW["steps"])


@pytest.mark.asyncio
async def test_a_shop_with_a_sizes_selector_has_them_clicked_on_product_pages_only():
    clicked = {}

    class Crawler(FakeCrawler):
        async def arun(self, url, config=None):
            clicked[url] = bool(config.js_code)
            return await super().arun(url, config)

    crawler = Crawler({"https://x.sk/": listing_result(["https://x.sk/rwanda/"]), "https://x.sk/rwanda/": coffee_page()})
    roaster = dict(ROASTER, selectors={"sizes": ".s button", "price": ".p", "weight": ".w"})
    await scrape.process_roaster(crawler, roaster, [], "2026-12-31")
    assert clicked == {"https://x.sk/": False, "https://x.sk/rwanda/": True}


def test_a_crossed_out_price_stored_by_the_old_rules_is_a_correction():
    def stored(day):
        return [{"url": f"https://{day}.sk/", "last_seen": day}]

    old = {"incuple": stored("2026-12-31"), "fabbrica-cafe": stored("2027-01-01"), "goriffee": stored("2026-12-31")}
    assert scrape.crossed_out_prices(old) == {"https://2026-12-31.sk/", "https://2027-01-01.sk/"}
    assert scrape.crossed_out_prices({"incuple": stored("2027-01-02")}) == set()
