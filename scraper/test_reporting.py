"""Tests for reporting.py: health records, annotations, the step summary, escalation."""

import pytest

import reporting


# --- Observability (issue #28): GITHUB_STEP_SUMMARY, ::warning:: annotations,
# --- data/scrape_status.yaml persistence, and repeated-failure escalation ---


def _statuses_by_slug(*, ok=(), failed=(), needs_js=(), partial=()):
    result = {}
    for slug in ok:
        result[slug] = {"name": slug.replace("-", " ").title(), "status": "ok"}
    for slug in failed:
        result[slug] = {"name": slug.replace("-", " ").title(), "status": "failed"}
    for slug in needs_js:
        result[slug] = {"name": slug.replace("-", " ").title(), "status": "needs_js"}
    for slug in partial:
        result[slug] = {"name": slug.replace("-", " ").title(), "status": "partial"}
    return result


def test_write_github_step_summary_writes_table(tmp_path):
    summary_path = tmp_path / "step_summary.md"
    statuses = _statuses_by_slug(ok=["kavoholik"], failed=["broken-roaster"], needs_js=["js-roaster"])

    reporting.write_github_step_summary(statuses, summary_path=str(summary_path))

    content = summary_path.read_text()
    assert "## Scrape run health" in content
    assert "| Roaster | Status | Products | Note |" in content
    assert "Kavoholik" in content and "| ok |" in content
    assert "Broken Roaster" in content and "| failed |" in content
    assert "Js Roaster" in content and "| needs_js |" in content
    # Verify new sections were added
    assert "## Product URLs by Roaster" in content


def test_write_github_step_summary_appends_not_overwrites(tmp_path):
    summary_path = tmp_path / "step_summary.md"
    summary_path.write_text("# Previous step's summary\n")
    statuses = _statuses_by_slug(ok=["kavoholik"])

    reporting.write_github_step_summary(statuses, summary_path=str(summary_path))

    content = summary_path.read_text()
    assert content.startswith("# Previous step's summary\n")
    assert "## Scrape run health" in content


def test_write_github_step_summary_reads_env_var_when_no_path_given(monkeypatch, tmp_path):
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    statuses = _statuses_by_slug(failed=["broken-roaster"])

    reporting.write_github_step_summary(statuses)

    assert "Broken Roaster" in summary_path.read_text()


def test_write_github_step_summary_noop_without_env_var(monkeypatch):
    # Not set locally (guard case from the issue) — must not raise, must not
    # try to write anywhere.
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    reporting.write_github_step_summary(_statuses_by_slug(ok=["kavoholik"]))  # no exception


def test_emit_warning_annotations_only_for_non_ok(capsys):
    statuses = _statuses_by_slug(ok=["kavoholik"], failed=["broken-roaster"], needs_js=["js-roaster"])

    reporting.emit_warning_annotations(statuses)

    out = capsys.readouterr().out
    assert "::warning::Roaster 'Broken Roaster' has status 'failed'" in out
    assert "::warning::Roaster 'Js Roaster' has status 'needs_js'" in out
    assert "Kavoholik" not in out


def test_emit_warning_annotations_silent_when_all_ok(capsys):
    reporting.emit_warning_annotations(_statuses_by_slug(ok=["kavoholik", "ready-after"]))
    assert capsys.readouterr().out == ""


# --- build_scrape_status_records --------------------------------------------


def test_build_scrape_status_records_first_ok_run_has_zero_streak():
    records = reporting.build_scrape_status_records(
        _statuses_by_slug(ok=["kavoholik"]), "2026-07-06", previous=None
    )
    assert records["kavoholik"] == {
        "name": "Kavoholik",
        "status": "ok",
        "last_run": "2026-07-06",
        "consecutive_non_ok": 0,
        "product_count": 0,
        "product_urls": [],
    }


def test_build_scrape_status_records_increments_streak_across_two_failed_runs():
    # Simulate two consecutive scrape runs where the same roaster stays
    # "failed" both times.
    run1 = reporting.build_scrape_status_records(
        _statuses_by_slug(failed=["broken-roaster"]), "2026-07-06", previous=None
    )
    assert run1["broken-roaster"]["consecutive_non_ok"] == 1

    run2 = reporting.build_scrape_status_records(
        _statuses_by_slug(failed=["broken-roaster"]), "2026-07-13", previous=run1
    )
    assert run2["broken-roaster"]["consecutive_non_ok"] == 2
    assert run2["broken-roaster"]["last_run"] == "2026-07-13"
    assert run2["broken-roaster"]["status"] == "failed"


def test_build_scrape_status_records_resets_streak_on_recovery():
    run1 = reporting.build_scrape_status_records(
        _statuses_by_slug(failed=["flaky-roaster"]), "2026-07-06", previous=None
    )
    assert run1["flaky-roaster"]["consecutive_non_ok"] == 1

    run2 = reporting.build_scrape_status_records(
        _statuses_by_slug(ok=["flaky-roaster"]), "2026-07-13", previous=run1
    )
    assert run2["flaky-roaster"]["consecutive_non_ok"] == 0
    assert run2["flaky-roaster"]["status"] == "ok"


def test_build_scrape_status_records_preserves_untouched_roasters():
    # A roaster not processed this run (e.g. --only filtered it out) keeps
    # its previous record untouched rather than being dropped.
    previous = {
        "untouched-roaster": {
            "name": "Untouched Roaster",
            "status": "failed",
            "last_run": "2026-06-01",
            "consecutive_non_ok": 5,
        }
    }
    records = reporting.build_scrape_status_records(
        _statuses_by_slug(ok=["kavoholik"]), "2026-07-06", previous=previous
    )
    assert records["untouched-roaster"] == previous["untouched-roaster"]
    assert records["kavoholik"]["consecutive_non_ok"] == 0


def test_build_scrape_status_records_partial_and_needs_js_count_as_non_ok():
    records = reporting.build_scrape_status_records(
        _statuses_by_slug(partial=["partial-roaster"], needs_js=["js-roaster"]),
        "2026-07-06",
        previous=None,
    )
    assert records["partial-roaster"]["consecutive_non_ok"] == 1
    assert records["js-roaster"]["consecutive_non_ok"] == 1


# --- escalate_repeated_failures -----------------------------------------------


def test_escalate_repeated_failures_prints_error_at_threshold(capsys):
    records = {
        "broken-roaster": {
            "name": "Broken Roaster",
            "status": "failed",
            "last_run": "2026-07-06",
            "consecutive_non_ok": 3,
        },
        "flaky-roaster": {
            "name": "Flaky Roaster",
            "status": "needs_js",
            "last_run": "2026-07-06",
            "consecutive_non_ok": 2,
        },
    }
    reporting.escalate_repeated_failures(records)

    out = capsys.readouterr().out
    assert "::error::Roaster 'Broken Roaster' has been non-ok for 3 consecutive runs" in out
    assert "Flaky Roaster" not in out


def test_escalate_repeated_failures_silent_below_threshold(capsys):
    records = {
        "flaky-roaster": {
            "name": "Flaky Roaster",
            "status": "needs_js",
            "last_run": "2026-07-06",
            "consecutive_non_ok": 2,
        },
    }
    reporting.escalate_repeated_failures(records)
    assert capsys.readouterr().out == ""


def test_escalate_repeated_failures_respects_custom_threshold(capsys):
    records = {
        "roaster": {"name": "Roaster", "status": "failed", "last_run": "2026-07-06", "consecutive_non_ok": 1},
    }
    reporting.escalate_repeated_failures(records, threshold=1)
    assert "::error::Roaster 'Roaster' has been non-ok for 1 consecutive runs" in capsys.readouterr().out


def test_list_entries_shows_the_facts_of_coffees_then_what_was_flagged():
    coffee = {
        "status": "ok", "last_seen": "2026-12-31", "name": "Huila", "url": "https://x.sk/huila", "origin": "Colombia", "process": "washed",
        "roast_type": "filter", "stock_status": "in-stock",
        "packaging": [{"weight_g": 250, "price": 9.5}, {"weight_g": 1000, "price": 34, "variant": "ground"}],
    }
    blend = {
        "status": "ok", "last_seen": "2026-12-31", "name": "House", "url": "https://x.sk/house", "origin": "Blend", "blend": True,
        "blend_origins": ["Brazil", "India"], "process": None, "roast_type": None, "missing_fields": ["roast_type"],
        "stock_status": None, "packaging": [{"weight_g": 250, "price": 8.0}],
    }
    entries = [
        {"status": "not_a_product", "last_seen": "2026-12-31", "url": "https://x.sk/mug"},
        coffee,
        blend,
        dict(blend, name="Secret", url="https://x.sk/secret", blend_origins=None, roast_type="espresso", missing_fields=None),
        dict(coffee, name="Old", url="https://x.sk/old", flagged=["price"]),
        {"status": "incomplete", "last_seen": "2026-12-31", "name": "Kenya", "url": "https://x.sk/kenya", "missing_fields": ["weight_g", "price"]},
        {"status": "unclear", "last_seen": "2026-12-31", "name": None, "url": "https://x.sk/odd", "missing_fields": ["is_coffee"]},
    ]

    assert reporting.list_entries(entries, "2026-12-31") == [
        "Huila | Colombia | washed | filter | 9.50 €/250 g, 34.00 €/1000 g (ground) | in-stock | https://x.sk/huila",
        "House | Blend (Brazil, India) | - | - | 8.00 €/250 g | - | https://x.sk/house",
        "Secret | Blend (-) | - | espresso | 8.00 €/250 g | - | https://x.sk/secret",
        "Old | Colombia | washed | filter | 9.50 €/250 g, 34.00 €/1000 g (ground) | in-stock | https://x.sk/old",
        "Flagged: 4",
        "House | missing: roast type | https://x.sk/house",
        "Old | missing: price | https://x.sk/old",
        "Kenya | missing: weight, price | https://x.sk/kenya",
        "- | missing: whether it is coffee | https://x.sk/odd",
        "Not a product: 1",
    ]


def test_list_entries_marks_what_was_kept_from_an_earlier_run():
    new = {
        "status": "ok", "last_seen": "2026-12-31", "name": "New", "url": "https://x.sk/new", "origin": "Kenya",
        "process": "washed", "roast_type": None, "missing_fields": ["roast_type"], "stock_status": "in-stock",
        "packaging": [{"weight_g": 250, "price": 9.5}],
    }
    old = dict(new, name="Old", url="https://x.sk/old", last_seen="2026-12-01")

    assert reporting.list_entries([new, old], "2026-12-31") == [
        "New | Kenya | washed | - | 9.50 €/250 g | in-stock | https://x.sk/new",
        "Old | Kenya | washed | - | 9.50 €/250 g | in-stock | https://x.sk/old | not read this time, last read 2026-12-01",
        "Flagged: 2",
        "New | missing: roast type | https://x.sk/new",
        "Old | missing: roast type | https://x.sk/old | not read this time, last read 2026-12-01",
        "Not a product: 0",
    ]


@pytest.mark.parametrize("name, shown", [
    ("Huila\n::error::broken\r\n```", "Huila ::error::broken '''"),
    ("\n::error::broken", "error::broken"),
])
def test_list_entries_keeps_a_shops_name_from_starting_a_line_of_its_own(name, shown):
    entry = {
        "status": "ok", "last_seen": "2026-12-31", "name": name, "url": "https://x.sk/a", "origin": "Kenya",
        "roast_type": None, "missing_fields": ["roast_type"], "packaging": [{"weight_g": 250, "price": 9.5}],
    }

    assert reporting.list_entries([entry], "2026-12-31") == [
        f"{shown} | Kenya | - | - | 9.50 €/250 g | - | https://x.sk/a",
        "Flagged: 1",
        f"{shown} | missing: roast type | https://x.sk/a",
        "Not a product: 0",
    ]


def test_list_entries_keeps_a_size_label_on_its_line():
    entry = {
        "status": "ok", "last_seen": "2026-12-31", "name": "Huila", "url": "https://x.sk/a", "origin": "Kenya",
        "roast_type": "filter", "packaging": [{"weight_g": 250, "price": 9.5, "variant": "ground\n```\r\n::error::broken"}],
    }

    assert reporting.list_entries([entry], "2026-12-31") == [
        "Huila | Kenya | - | filter | 9.50 €/250 g (ground ''' ::error::broken) | - | https://x.sk/a",
        "Flagged: 0",
        "Not a product: 0",
    ]


def test_write_entries_summary_puts_the_lines_in_a_code_block(monkeypatch, tmp_path):
    summary_path = tmp_path / "step_summary.md"
    summary_path.write_text("- https://x.sk/a\n")
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))

    reporting.write_entries_summary(["X (ok):", "  Huila"])

    assert summary_path.read_text() == "- https://x.sk/a\n\n\n## What was read\n\n```text\nX (ok):\n  Huila\n```\n"
