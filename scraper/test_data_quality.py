"""Tests for data_quality.py: the counts, the history file and what counts as a drop. No network."""

import json

import pytest
import yaml

import data_quality
from data_quality import COLUMNS, COUNTS, add_run, count, find_drop, load_history, summarize

DAY = "2026-12-26"


def ok(url, last_seen=DAY, **extra):
    return {"status": "ok", "url": url, "last_seen": last_seen, **extra}


def gap(status, url, *facts):
    return {"status": status, "url": url, "last_seen": DAY, "missing_fields": list(facts)}


def oks(number, last_seen=DAY):
    return [ok(f"u{i}", last_seen) for i in range(number)]


def run(day=DAY, **last_runs):
    """scrape_status.yaml for roasters `a` and `b`, both processed on `day` unless given."""
    return {slug: {"status": "ok", "last_run": last_runs.get(slug, day)} for slug in ("a", "b")}


def numbers(**given):
    return {**dict.fromkeys(COUNTS, 0), **given}


def reads(rows):
    return [(row["date"], row["roaster"], row["read"]) for row in rows]


def held(*rows):
    return [{"date": day, "read": read} for day, read in rows]


def test_counts_each_kind_of_entry():
    entries = [
        ok("read"),
        ok("flagged", "2026-12-20", flagged=["price"]),
        ok("flagged-today", flagged=["product_page"]),
        ok("not-loaded-or-not-found", "2026-12-25"),
        gap("incomplete", "i", "origin", "roast_type"),
        gap("ok", "published-without-roast", "roast_type"),
        gap("unclear", "u", "price"),
        {"status": "not_a_product", "url": "n", "last_seen": DAY},
    ]
    assert count(entries, DAY) == numbers(
        read=1, flagged=2, incomplete=1, unclear=1,
        missing_price=2, missing_product_page=1, missing_origin=1, missing_roast_type=2,
    )  # fmt: skip


def test_a_coffee_sold_in_both_roasts_counts_once():
    entries = [ok("u", roast_type="filter"), ok("u", roast_type="espresso")]
    assert count(entries, DAY) == numbers(read=1)
    assert count([dict(e, flagged=["price"]) for e in entries], DAY) == numbers(flagged=1, missing_price=1)


def test_every_fact_the_schema_allows_has_a_column():
    schema = yaml.safe_load((data_quality.ROOT / "data/products.schema.yaml").read_text())["definitions"]
    kinds = ("incomplete_product", "unclear_page")
    facts = {fact for kind in kinds for fact in schema[kind]["properties"]["missing_fields"]["items"]["enum"]}
    assert facts == set(data_quality.FACTS)


def test_adds_a_row_only_when_the_numbers_change():
    first = add_run([], run(), {"a": oks(3), "b": []})
    assert reads(first) == [(DAY, "a", 3), (DAY, "b", 0)]

    next_day = {"a": oks(3, "2026-12-27"), "b": []}
    assert add_run(first, run("2026-12-27"), next_day) == first

    next_day["b"] = [gap("unclear", "u", "price")]
    [*old, new] = add_run(first, run("2026-12-27"), next_day)
    assert old == first
    assert (new["date"], new["roaster"], new["unclear"]) == ("2026-12-27", "b", 1)


def test_second_run_on_the_same_day_replaces_the_first():
    monday = add_run([], run("2026-12-25"), {"a": oks(3, "2026-12-25")})
    worse = add_run(monday, run(), {"a": oks(1)})
    assert reads(worse)[2:] == [(DAY, "a", 1)]
    assert reads(add_run(worse, run(), {"a": oks(2)}))[2:] == [(DAY, "a", 2)]
    assert add_run(worse, run(), {"a": oks(3)}) == monday


def test_roasters_not_processed_in_this_run_get_no_row():
    status = run(b="2026-12-01")  # removed from roasters.yaml, or left out with --only
    assert reads(add_run([], status, {"a": oks(1), "b": oks(5)})) == [(DAY, "a", 1)]


def test_failed_run_reads_nothing_and_the_next_good_one_is_recorded_again():
    products = {"a": oks(4, "2026-12-24")}
    rows = add_run([], run("2026-12-24"), products)
    rows = add_run(rows, run("2026-12-25"), products)
    rows = add_run(rows, run(), {"a": oks(4)})
    assert [row[2] for row in reads(rows) if row[1] == "a"] == [4, 0, 4]


@pytest.mark.parametrize(
    ("high", "read", "is_drop"),
    [(10, 5, False), (10, 4, True), (3, 0, True), (2, 0, False), (4, 1, True), (5, 8, False)],
)
def test_drop_needs_less_than_half_and_three_fewer(high, read, is_drop):
    drop = find_drop(held(("2026-12-01", high), (DAY, read)), oks(read), DAY)
    assert drop == ((numbers(read=read), high, "2026-12-25") if is_drop else None)


def test_a_count_holds_until_the_next_row():
    rows = held(("2026-11-01", 10), ("2026-12-12", 9), ("2026-12-13", 4))
    assert find_drop(rows, oks(4, "2026-12-25"), "2026-12-25")[1:] == (10, "2026-12-11")
    assert find_drop(rows, oks(4), "2026-12-26")[1:] == (9, "2026-12-12")
    assert find_drop(rows, oks(4, "2026-12-27"), "2026-12-27") is None


def test_a_drop_is_found_even_if_its_row_was_not_recorded():
    assert find_drop(held(("2026-12-01", 10)), oks(4), DAY)[1:] == (10, "2026-12-25")


def test_no_history_is_no_drop():
    assert find_drop([], oks(1), DAY) is None


def test_summary_shows_totals_and_change():
    first = add_run([], run("2026-12-25"), {"a": oks(3, "2026-12-25"), "b": oks(2, "2026-12-25")})
    assert "| Read | 5 | – |" in summarize([], first, run("2026-12-25"))

    second = add_run(first, run(), {"a": oks(1), "b": [*oks(2), gap("incomplete", "i", "weight_g")]})
    text = summarize(first, second, run())
    assert "| Read | 3 | -2 |" in text
    assert "| Incomplete | 1 | +1 |" in text
    assert "| Missing `weight_g` | 1 | +1 |" in text
    assert "| Unclear | 0 | +0 |" in text


def test_main_writes_the_history_and_the_run_summary(monkeypatch, tmp_path):
    (tmp_path / "data").mkdir()
    (tmp_path / "data/scrape_status.yaml").write_text(json.dumps(run()))
    (tmp_path / "data/products.yaml").write_text(json.dumps({"a": oks(3)}))
    path = tmp_path / "data/quality_history.csv"
    monkeypatch.setattr(data_quality, "ROOT", tmp_path)
    monkeypatch.setattr(data_quality, "HISTORY_PATH", path)
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))

    assert load_history(path) == []
    data_quality.main()
    written = path.read_text()
    assert written.splitlines()[:2] == [",".join(COLUMNS), f"{DAY},a,3" + ",0" * (len(COUNTS) - 1)]
    assert reads(load_history(path)) == [(DAY, "a", 3), (DAY, "b", 0)]
    data_quality.main()
    assert path.read_text() == written
    assert (tmp_path / "summary.md").read_text().count("| Read | 3 |") == 2
