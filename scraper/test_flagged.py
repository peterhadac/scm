"""What happens to a page the rules can't read in full: kept, flagged, reported."""

import csv
from datetime import date, timedelta
from pathlib import Path

import jsonschema
import pytest
import yaml

import compare_rules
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
# How that same coffee is stored: on the site, with the gap still written down.
NOT_STATED = dict(INCOMPLETE, status="ok")
NO_ORIGIN = PageReading(
    COFFEE, [dict(INCOMPLETE, origin=None, missing_fields=["origin", "roast_type"])], ["origin", "roast_type"], "Rwanda"
)


def test_a_full_reading_replaces_a_flagged_entry():
    fresh = entry(last_seen=TODAY)
    assert scrape.merge_reading(URL, [entry(flagged=["price"])], PageReading(COFFEE, [fresh], [], "Rwanda"), TODAY) == [fresh]


@pytest.mark.parametrize("last_seen, kept", [("2026-12-05", True), ("2026-12-04", False)])
def test_last_good_facts_stay_for_21_days(last_seen, kept):
    [stored] = scrape.merge_reading(URL, [entry(last_seen=last_seen)], FLAGGED, TODAY)
    if kept:
        assert stored == entry(last_seen=last_seen, flagged=["roast_type"])  # last_seen is not advanced
    else:
        assert stored == NOT_STATED  # stays on the site, but no longer under a roast its page doesn't state


@pytest.mark.parametrize("priors", [[], [INCOMPLETE], [dict(NOT_STATED, last_seen="2026-12-20")]])
def test_a_coffee_missing_only_its_roast_type_is_published_without_one(priors):
    [stored] = scrape.merge_reading(URL, priors, FLAGGED, TODAY)
    assert stored == NOT_STATED
    assert (stored["roast_type"], reporting.flagged_gaps(stored)) == (None, ["roast_type"])
    storage.validate_entry(stored)


def test_a_coffee_missing_anything_else_stays_off_the_site():
    assert scrape.merge_reading(URL, [], NO_ORIGIN, TODAY) == NO_ORIGIN.entries
    [kept] = scrape.merge_reading(URL, [NOT_STATED], NO_ORIGIN, TODAY)  # already published: 21 days, like any other
    assert (kept["status"], kept["flagged"]) == ("ok", ["origin", "roast_type"])
    storage.validate_entry(kept)


def test_a_roast_found_later_replaces_the_entry_without_one():
    fresh = [entry(last_seen=TODAY, roast_type=roast) for roast in ("filter", "espresso")]
    assert scrape.merge_reading(URL, [NOT_STATED], PageReading(COFFEE, fresh, [], "Rwanda"), TODAY) == fresh


@pytest.mark.parametrize("bad", [entry(roast_type=None), entry(missing_fields=["roast_type"])])
def test_schema_wants_a_missing_roast_type_written_down(bad):
    with pytest.raises(jsonschema.ValidationError):
        storage.validate_entry(bad)


def test_comparison_knows_a_coffee_published_without_its_roast_type():
    full = PageReading(COFFEE, [entry()], [], "Rwanda")
    assert compare_rules.compare_url([NOT_STATED], FLAGGED) == ("same", [])
    assert compare_rules.compare_url([NOT_STATED], full) == ("differs", ["roast_type"])
    assert compare_rules.compare_url([NOT_STATED], NO_ORIGIN) == ("lost", ["origin", "roast_type"])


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
    new, known = report.split("### Flagged before")
    assert "- [`@octocat 'kava'`](https://x.sk/1): price (still on the site until 2027-01-10)" in new
    assert "<summary>Shop (1)</summary>" in known
    assert "- [`Rwanda`](https://x.sk/2): roast type" in known


def test_report_keeps_coffees_shown_without_a_roast_apart_from_hidden_ones():
    products = {
        "shop": [
            dict(NOT_STATED, url="https://x.sk/shown"),
            entry(url="https://x.sk/until", flagged=["roast_type"]),
            dict(INCOMPLETE, url="https://x.sk/hidden", missing_fields=["origin"]),
            dict(NOT_STATED, url="https://x.sk/leaving", flagged=["origin", "roast_type"], last_seen="2026-12-20"),
        ]
    }
    report = reporting.build_flagged_report(products, [ROASTER], {"https://x.sk/shown"})
    assert report.startswith("4 pages")
    hidden, shown = report.split("## On the site, as \"Roast not stated\" (2)")
    assert "## Off the site, or leaving it (2)" in hidden
    assert "(https://x.sk/hidden): origin\n" in hidden
    assert "(https://x.sk/leaving): origin, roast type (still on the site until 2027-01-10)" in hidden
    new, known = shown.split("### Flagged before")
    assert "(https://x.sk/until): roast type (shown with its last known roast until 2027-01-10)" in new
    assert "(https://x.sk/shown): roast type\n" in known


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


def test_a_missing_roast_type_never_starts_a_second_price_series():
    def rows(known, *roasts):
        return storage.build_price_history_rows({"shop": [entry(roast_type=r) for r in roasts]}, TODAY, known)

    without = {("shop", URL, 250, "", ""): 9.0}
    assert rows(without, "espresso") == rows(without, "filter", "espresso") == rows(without, None) == []
    # Both roasts had their own rows; the one without a roast isn't a new coffee.
    per_roast = {("shop", URL, 250, "", "filter"): 9.0, ("shop", URL, 250, "", "espresso"): 10.0}
    assert [(r["roast_type"], r["correction"]) for r in rows(per_roast, None)] == [("", "1")]
    # From then on, its price changes are real ones.
    assert [r["correction"] for r in rows({**per_roast, ("shop", URL, 250, "", ""): 8.0}, None)] == [""]


async def test_a_coffee_hidden_until_now_is_not_recorded_as_news(monkeypatch, tmp_path):
    paths = {f"{k}_path": tmp_path / k for k in ("roasters", "products", "status", "history")}
    paths["roasters_path"].write_text("roasters:\n- {name: Shop, slug: shop, url: u, scrape_url: u, metadata: {city: X}}\n")
    unclear = {"url": "https://x.sk/unclear/", "status": "unclear", "name": "Mix", "missing_fields": ["is_coffee"], "last_seen": "2026-07-14"}
    # Read today: after a long gap no coffee there would be news.
    read_today = {"last_seen": date.today().isoformat()}
    storage.save_products({"shop": [INCOMPLETE | read_today, unclear]}, paths["products_path"])
    paths["history_path"].write_text(f"{','.join(storage.PRICE_HISTORY_COLUMNS)}\n2026-07-14,shop,{URL},250,7.5,Rwanda,,,\n")
    fresh = NOT_STATED | read_today
    today = {"entries": [fresh, dict(fresh, url="https://x.sk/new/"), dict(fresh, url=unclear["url"])]}

    async def process(crawler, roaster, existing, day):
        # Published before its page is read, so also when the shop can't be.
        assert existing[0] == fresh
        return today["entries"], "ok"

    monkeypatch.setattr(scrape, "process_roaster", process)
    await scrape.run(**paths)
    cheaper = [{"weight_g": 250, "price": 8.0}]
    today["entries"] = [dict(e, packaging=cheaper) for e in today["entries"]]
    await scrape.run(**paths)
    with open(paths["history_path"], newline="", encoding="utf-8") as f:
        recorded = [(r["url"], r["price"], r["correction"]) for r in csv.DictReader(f)]
    assert recorded[1:] == [
        (URL, "9.0", "1"), ("https://x.sk/new/", "9.0", ""), (unclear["url"], "9.0", "1"),
        (URL, "8.0", ""), ("https://x.sk/new/", "8.0", ""), (unclear["url"], "8.0", ""),
    ]


@pytest.mark.parametrize("days_unread, mark", [(1, ""), (7, ""), (8, "1")])
async def test_a_coffee_first_seen_after_a_long_gap_is_not_recorded_as_news(monkeypatch, tmp_path, days_unread, mark):
    paths = {f"{k}_path": tmp_path / k for k in ("roasters", "products", "status", "history")}
    shop = "- {{name: {0}, slug: {0}, url: u, scrape_url: u, metadata: {{city: X}}}}\n"
    paths["roasters_path"].write_text("roasters:\n" + shop.format("gap") + shop.format("daily"))
    last_read = (date.today() - timedelta(days=days_unread)).isoformat()
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    storage.save_products({
        "gap": [entry(last_seen=last_read), {"url": "https://x.sk/old/", "status": "not_a_product", "last_seen": "2026-07-14"}],
        "daily": [entry(url="https://y.sk/a/", last_seen=yesterday)],
    }, paths["products_path"])
    paths["history_path"].write_text(
        f"{','.join(storage.PRICE_HISTORY_COLUMNS)}\n2026-07-14,gap,{URL},250,7.5,Rwanda,,,\n2026-07-14,daily,https://y.sk/a/,250,9.0,Rwanda,,,\n"
    )
    new = {"gap": "https://x.sk/new/", "daily": "https://y.sk/new/"}

    async def process(crawler, roaster, existing, day):
        coffees = [e for e in existing if e["status"] == "ok"]
        return [dict(e, last_seen=day) for e in [*coffees, entry(url=new[roaster["slug"]])]], "ok"

    monkeypatch.setattr(scrape, "process_roaster", process)
    await scrape.run(**paths)
    with open(paths["history_path"], newline="", encoding="utf-8") as f:
        recorded = {r["url"]: r["correction"] for r in list(csv.DictReader(f))[2:]}
    # A stored coffee's new price is a real change, however long the gap was.
    assert recorded == {URL: "", new["gap"]: mark, new["daily"]: ""}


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


def test_a_checked_page_is_only_counted_until_something_else_is_missing():
    checked = {URL: ["roast_type"]}
    products = {"shop": [NOT_STATED, dict(NOT_STATED, url="https://x.sk/other", name="Other")]}
    report = reporting.build_flagged_report(products, [ROASTER], checked=checked)
    assert URL + ")" not in report and "https://x.sk/other" in report and "1 more pages" in report
    for listed in (dict(NOT_STATED, missing_fields=["price", "roast_type"]), entry(flagged=["roast_type"])):
        assert URL + ")" in reporting.build_flagged_report({"shop": [listed]}, [ROASTER], checked=checked)
    assert reporting.build_flagged_report({"shop": [NOT_STATED]}, [ROASTER], checked=checked) == ""


def test_report_lists_a_blend_read_with_one_origin_until_its_page_is_checked():
    half_read = entry(url="https://x.sk/half", name="Harmony Espresso Blend", origin="Brazil")
    products = {"shop": [
        half_read, dict(half_read, roast_type="filter"),  # its second roast: one line
        entry(url="https://x.sk/zmes", name="Štandardná zmes", origin="Brazil"),
        entry(url="https://x.sk/real", name="House Blend", origin="Blend"),
        entry(url="https://x.sk/checked", name="Brazil blend", origin="Brazil"),
        entry(url="https://x.sk/hidden", name="Dark blend", origin=None, status="incomplete", missing_fields=["origin"]),
        entry(url="https://x.sk/plain", name="Blender's choice"),
    ]}
    checked = {"https://x.sk/checked": ["one_origin"]}
    report = reporting.build_flagged_report(products, [ROASTER], checked=checked)
    blends, missing = report.split("## Off the site, or leaving it (1)")
    assert "## Called a blend, but with one origin (2)" in blends
    assert "- [`Harmony Espresso Blend`](https://x.sk/half) (Shop): Brazil\n" in blends
    assert "(https://x.sk/zmes)" in blends and "(https://x.sk/hidden)" in missing
    assert "x.sk/real" not in report and "x.sk/checked" not in report and "x.sk/plain" not in report
    assert "1 more pages" in report
    assert "with one origin (2)" in reporting.build_flagged_report({"shop": products["shop"][:3]}, [ROASTER])
    assert reporting.build_flagged_report({"shop": [products["shop"][4]]}, [ROASTER], checked=checked) == ""


def test_a_checked_origin_never_hides_a_missing_fact():
    blend = dict(NOT_STATED, name="Brazil blend")
    report = reporting.build_flagged_report({"shop": [blend]}, [ROASTER], checked={URL: ["one_origin"]})
    assert "Called a blend" not in report and f"({URL}): roast type" in report and "more pages" not in report
    report = reporting.build_flagged_report({"shop": [blend]}, [ROASTER], checked={URL: ["roast_type"]})
    assert "Called a blend" in report and "Roast not stated" not in report


def test_a_cut_report_keeps_the_blends():
    products = {"shop": [dict(NOT_STATED, url=f"https://x.sk/{i}/" + "a" * 100) for i in range(900)]}
    products["shop"].append(entry(name="Harmony Blend"))
    report = reporting.build_flagged_report(products, [ROASTER])
    assert f"({URL}) (Shop): Rwanda" in report
    assert f"{901 - report.count(chr(10) + '- [')} more pages are not shown" in report


def test_a_cut_report_says_how_many_pages_it_leaves_out():
    products = {"shop": [dict(NOT_STATED, url=f"https://x.sk/{i}/" + "a" * 100) for i in range(900)]}
    report = reporting.build_flagged_report(products, [ROASTER])
    assert f"{900 - report.count(chr(10) + '- [')} more pages are not shown" in report


@pytest.mark.parametrize("text", ["- https://x.sk/", "https://x.sk/: roast_type", "https://x.sk/: [a]\nhttps://x.sk/: [b]", "a: ["])
def test_a_broken_checked_pages_file_is_an_error(tmp_path, text):
    path = tmp_path / "checked_pages.yaml"
    path.write_text(text)
    with pytest.raises((ValueError, yaml.YAMLError)):
        storage.load_checked_pages(path)


async def test_a_broken_checked_pages_file_costs_only_the_filter(tmp_path, monkeypatch, capsys):
    def broken():
        raise ValueError("typo")

    monkeypatch.setattr(scrape, "load_checked_pages", broken)
    for name, text in (("roasters", "roasters: []"), ("products", "{}")):
        (tmp_path / f"{name}.yaml").write_text(text)
    report = tmp_path / "flagged.md"
    await scrape.run(
        roasters_path=tmp_path / "roasters.yaml", products_path=tmp_path / "products.yaml",
        status_path=tmp_path / "status.yaml", history_path=tmp_path / "history.csv", flagged_path=report,
    )
    assert report.exists() and "::warning::" in capsys.readouterr().out


def test_the_checked_pages_file_names_known_facts():
    checked = storage.load_checked_pages()
    assert checked and all(facts and set(facts) <= {*reporting.GAP_LABELS, reporting.ONE_ORIGIN} for facts in checked.values())
