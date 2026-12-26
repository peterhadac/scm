"""Stand-ins for crawled pages and crawlers, shared by the scraper tests."""

from types import SimpleNamespace

import pytest

import scrape


def fake_result(
    success=True,
    html="",
    markdown=None,
    links=None,
    url="https://x.sk/",
    redirected_url=None,
):
    return SimpleNamespace(
        success=success,
        html=html,
        markdown=markdown,
        links=links or {"internal": []},
        url=url,
        redirected_url=redirected_url,
    )


class FakeCrawler:
    """Duck-typed stand-in for crawl4ai's AsyncWebCrawler: `.arun(url, config)`."""

    def __init__(self, responses):
        self.responses = responses  # dict url -> fake_result(...)
        self.calls = []

    async def arun(self, url, config=None):
        self.calls.append(url)
        result = self.responses.get(url)
        if result is None:
            return fake_result(success=False)
        return result


@pytest.fixture(autouse=True)
def _no_real_politeness_sleep(monkeypatch):
    """process_roaster/run() now insert a real POLITENESS_DELAY_SECONDS
    sleep (issue #27) between same-domain fetches, and most tests exercise
    a roaster with several discovered pages/products — without this, the
    suite would burn several real seconds per such test. Stub
    asyncio.sleep to return instantly by default; the dedicated
    politeness-delay tests install their own instrumented stub (via
    the same `monkeypatch` fixture instance, which simply overrides this)
    to actually verify the call happens with the right arguments.
    """

    async def instant_sleep(seconds):
        return None

    monkeypatch.setattr(scrape.asyncio, "sleep", instant_sleep)
    monkeypatch.setattr(scrape, "SECOND_TRY_DELAY_SECONDS", 0)  # some tests put the real sleep back


LONG_TEXT = "x" * 200


def listing_result(product_urls):
    links = {"internal": [{"href": u, "text": "Coffee"} for u in product_urls]}
    return fake_result(html=LONG_TEXT, links=links, url="https://x.sk/")


def _ok_prior_entry(url, name="Old Coffee"):
    return {
        "name": name,
        "url": url,
        "status": "ok",
        "last_seen": "2026-07-01",
        "packaging": [{"weight_g": 250, "price": 9.0}],
    }


def _listing_roaster(**overrides):
    return dict(
        {"name": "X", "url": "https://x.sk/", "scrape_url": "https://x.sk/espresso/"}, **overrides
    )
