"""What happens to a page the rules can't read in full: kept, flagged, reported."""

import csv
from pathlib import Path

import pytest

import reporting
import rules
import scrape
import storage
from rules import COFFEE, NOT_COFFEE, UNCLEAR, PageReading

URL = "https://x.sk/a/"
TODAY = "2026-12-26"
ROASTER = {"name": "Shop", "slug": "shop", "url": "https://x.sk/", "scrape_url": "https://x.sk/"}


def entry(**overrides):
    base = {
        "name": "Rwanda", "url": URL, "origin": "Rwanda", "process": None, "roast_type": "espresso",
        "status": "ok", "last_seen": "2026-12-20", "packaging": [{"weight_g": 250, "price": 9.0}],
    }
    return base | overrides


INCOMPLETE = entry(status="incomplete", roast_type=None, missing_fields=["roast_type"], last_seen=TODAY)
FLAGGED = PageReading(COFFEE, [INCOMPLETE], ["roast_type"], "Rwanda")


def test_a_full_reading_replaces_a_flagged_entry():
    fresh = entry(last_seen=TODAY)
    assert scrape.merge_reading(URL, [entry(flagged=["price"])], PageReading(COFFEE, [fresh], [], "Rwanda"), TODAY) == [fresh]


@pytest.mark.parametrize("last_seen, kept", [("2026-12-05", True), ("2026-12-04", False)])
def test_last_good_facts_stay_for_21_days(last_seen, kept):
    [stored] = scrape.merge_reading(URL, [entry(last_seen=last_seen)], FLAGGED, TODAY)
    if kept:
        assert stored == entry(last_seen=last_seen, flagged=["roast_type"])  # last_seen is not advanced
    else:
        assert stored == INCOMPLETE


def test_both_roasts_of_a_flagged_coffee_are_kept():
    priors = [entry(roast_type="filter"), entry()]
    assert [e["roast_type"] for e in scrape.merge_reading(URL, priors, FLAGGED, TODAY)] == ["filter", "espresso"]


def test_a_known_coffee_that_stops_looking_like_a_product_stays_flagged():
    gone = PageReading(NOT_COFFEE, name="Rwanda")
    [kept] = scrape.merge_reading(URL, [entry()], gone, TODAY)
    assert (kept["status"], kept["flagged"]) == ("ok", ["product_page"])
    [expired] = scrape.merge_reading(URL, [entry(last_seen="2026-11-01")], gone, TODAY)
    assert (expired["status"], expired["missing_fields"]) == ("unclear", ["product_page"])
    [still] = scrape.merge_reading(URL, [expired], gone, TODAY)
    assert still["status"] == "unclear"
    storage.validate_entry(still)


def test_a_page_renamed_to_something_else_is_dropped_at_once():
    [stored] = scrape.merge_reading(URL, [entry()], PageReading(NOT_COFFEE, name="Mlynček Timemore"), TODAY)
    assert stored == {"url": URL, "status": "not_a_product", "last_seen": TODAY}


def test_an_unclear_new_page_is_stored_and_flagged():
    [stored] = scrape.merge_reading(URL, [], PageReading(UNCLEAR, gaps=["is_coffee"], name="2hands cap"), TODAY)
    storage.validate_entry(stored)
    assert (stored["status"], reporting.flagged_gaps(stored)) == ("unclear", ["is_coffee"])


async def test_a_page_that_crashes_the_rules_costs_only_that_coffee(monkeypatch):
    def broken(*args):
        raise ValueError("boom")

    async def discovered(*args):
        return [URL], "ok"

    async def pages(*args):
        return {URL: type("R", (), {"success": True, "html": "<p>" + "x" * 300})()}

    monkeypatch.setattr(scrape, "read_page", broken)
    monkeypatch.setattr(scrape, "discover_product_urls", discovered)
    monkeypatch.setattr(scrape, "_fetch_product_pages", pages)
    entries, status = await scrape.process_roaster(None, ROASTER, [entry()], TODAY)
    assert status == "ok"
    assert entries == [entry(flagged=["error"])]


def test_report_lists_new_pages_first_and_folds_the_known_ones():
    products = {
        "shop": [
            entry(url="https://x.sk/1", flagged=["price"], name="@octocat `kava`"),
            dict(INCOMPLETE, url="https://x.sk/2"),
            dict(INCOMPLETE, url="https://x.sk/2", roast_type=None),  # its second roast: one line
            entry(url="https://x.sk/3"),
            {"url": "https://x.sk/4", "status": "not_a_product", "last_seen": TODAY},
        ],
        "untracked": [INCOMPLETE],
    }
    report = reporting.build_flagged_report(products, [ROASTER], {"https://x.sk/2"})
    assert report.startswith("2 pages")
    new, known = report.split("## Flagged before")
    assert "- [`@octocat 'kava'`](https://x.sk/1): price (still on the site until 2027-01-10)" in new
    assert "<summary>Shop (1)</summary>" in known
    assert "- [`Rwanda`](https://x.sk/2): roast type" in known


def test_report_is_empty_when_nothing_is_flagged():
    assert reporting.build_flagged_report({"shop": [entry()]}, [ROASTER]) == ""


def test_report_fits_in_a_github_issue():
    products = {"shop": [dict(INCOMPLETE, url=f"https://x.sk/{i}-{'x' * 80}") for i in range(2000)]}
    assert len(reporting.build_flagged_report(products, [ROASTER])) < 65_536


async def test_an_unreachable_roaster_gets_a_second_try(monkeypatch, tmp_path):
    config = tmp_path / "roasters.yaml"
    config.write_text("roasters:\n" + "".join(
        f"- {{name: {n}, slug: {n}, url: u, scrape_url: u, metadata: {{city: X}}}}\n" for n in ("throttled", "fine")
    ))
    tries = []

    async def process(crawler, roaster, existing, today):
        tries.append(roaster["name"])
        ok = roaster["name"] == "fine" or tries.count("throttled") == 2
        return ([entry(last_seen=today)], "ok") if ok else (existing, "failed")

    monkeypatch.setattr(scrape, "process_roaster", process)
    monkeypatch.setattr(scrape, "SECOND_TRY_DELAY_SECONDS", 0)
    paths = {f"{k}_path": tmp_path / k for k in ("products", "status", "history")}
    await scrape.run(roasters_path=config, **paths)
    assert sorted(tries) == ["fine", "throttled", "throttled"]
    assert {r["status"] for r in storage.load_scrape_status(paths["status_path"]).values()} == {"ok"}


def test_price_the_ai_misread_is_recorded_as_a_correction(tmp_path):
    products = {"shop": [entry(), entry(url="https://x.sk/b/")]}
    known = {("shop", URL, 250, "", ""): 7.5, ("shop", "https://x.sk/b/", 250, "", ""): 7.5}
    rows = storage.build_price_history_rows(products, TODAY, known, {URL})
    assert {r["url"]: r["correction"] for r in rows} == {URL: "1", "https://x.sk/b/": ""}


def test_stored_price_history_has_the_header_we_append_to():
    with open(storage.HISTORY_PATH, newline="", encoding="utf-8") as f:
        assert tuple(next(csv.reader(f))) == storage.PRICE_HISTORY_COLUMNS


def test_the_scraper_uses_no_ai():
    folder = Path(rules.__file__).parent
    for name in (
        "scrape.py", "discovery.py", "storage.py", "reporting.py",
        "rules.py", "normalize.py", "compare_rules.py", "pyproject.toml",
    ):
        assert "openai" not in (folder / name).read_text().lower(), name
    assert "OPENROUTER" not in (folder.parent / ".github/workflows/scrape.yml").read_text()
