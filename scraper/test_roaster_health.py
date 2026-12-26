"""Tests for roaster_health.py: which issues are opened, updated and closed. No network."""

import json
import subprocess
import sys

import pytest

import roaster_health
import scrape
from roaster_health import Action, apply, gh_args, plan

NAME = "Pražiareň O'Žltý"
TITLE = f"Roaster health: {NAME}"
ROASTERS = [{"name": NAME, "slug": "zlty"}]
OK_ENTRY = {"status": "ok"}


def record(status="ok", streak=0):
    return {"zlty": {"name": NAME, "status": status, "consecutive_non_ok": streak}}


def issue(number=7, title=TITLE, body="old text", login="app/github-actions"):
    return {"number": number, "title": title, "body": body, "author": {"login": login}}


def incomplete(*fields):
    return {"status": "incomplete", "missing_fields": list(fields)}


def test_threshold_matches_the_scraper():
    assert roaster_health.NON_OK_THRESHOLD == scrape.CONSECUTIVE_NON_OK_ALERT_THRESHOLD


def test_opens_an_issue_at_three_non_ok_runs():
    [action] = plan(ROASTERS, record("suspect", 3), {"zlty": [OK_ENTRY]}, [])
    assert (action.kind, action.title) == ("create", TITLE)
    assert "non-ok for 3 scrape runs" in action.text
    assert "`suspect`" in action.text


def test_two_non_ok_runs_open_nothing_even_without_published_coffees():
    assert plan(ROASTERS, record("failed", 2), {}, []) == []


def test_opens_an_issue_for_an_ok_roaster_without_published_coffees():
    entries = [incomplete("roast_type"), incomplete("origin", "roast_type"), {"status": "not_a_product"}]
    [action] = plan(ROASTERS, record(), {"zlty": entries}, [])
    assert action.kind == "create"
    assert "none of its coffees are published" in action.text
    assert "Incomplete entries: 2 (most often missing: `roast_type` 2×, `origin` 1×)." in action.text
    assert "Unclear" not in action.text


@pytest.mark.parametrize("products", [{}, {"zlty": []}])
def test_ok_roaster_without_any_entries_needs_attention(products):
    [action] = plan(ROASTERS, record(), products, [])
    assert "Incomplete entries: 0." in action.text


def test_unclear_entries_are_counted_and_not_published():
    entries = [{"status": "unclear"}, {"status": "unclear"}, incomplete("price")]
    [action] = plan(ROASTERS, record(), {"zlty": entries}, [])
    assert "Unclear entries: 2." in action.text


def test_flagged_ok_entry_counts_as_published():
    assert plan(ROASTERS, record(), {"zlty": [{"status": "ok", "flagged": ["price"]}]}, []) == []


def test_unknown_status_is_not_published_and_does_not_fail():
    products = {"zlty": [{"status": "something-new"}, {}]}
    assert [a.kind for a in plan(ROASTERS, record(), products, [])] == ["create"]
    assert plan(ROASTERS, record(), {"zlty": [*products["zlty"], OK_ENTRY]}, []) == []


def test_updates_the_open_issue_only_when_the_text_changed():
    [update] = plan(ROASTERS, record("failed", 4), {}, [issue()])
    assert (update.kind, update.number) == ("update", 7)
    assert plan(ROASTERS, record("failed", 4), {}, [issue(body=update.text)]) == []


def test_closes_the_issue_when_the_roaster_recovers():
    [action] = plan(ROASTERS, record(), {"zlty": [OK_ENTRY, OK_ENTRY]}, [issue()])
    assert (action.kind, action.number) == ("close", 7)
    assert "Published coffees: 2." in action.text


def test_closing_below_the_threshold_does_not_claim_a_recovery():
    [action] = plan(ROASTERS, record("failed", 2), {"zlty": [OK_ENTRY]}, [issue()])
    assert action.kind == "close"
    assert "non-ok for 2 scrape runs" in action.text
    assert "without errors" not in action.text


def test_closes_the_issue_of_a_removed_roaster():
    [action] = plan(ROASTERS, record(), {"zlty": [OK_ENTRY]}, [issue(title="Roaster health: Gone")])
    assert (action.kind, action.title) == ("close", "Roaster health: Gone")
    assert "no longer in `roasters.yaml`" in action.text


def test_roaster_missing_from_the_status_file_changes_nothing():
    assert plan(ROASTERS, {}, {}, []) == []
    assert plan(ROASTERS, {}, {}, [issue()]) == []


def test_leaves_other_issues_alone():
    others = [
        issue(1, title="Site deploy failing"),
        issue(2, title="Roaster health: Gone", login="peterhadac"),
        issue(3, login="peterhadac"),
    ]
    assert plan(ROASTERS, record(), {"zlty": [OK_ENTRY]}, others) == []


def test_title_must_match_exactly():
    longer = issue(title=f"{TITLE} Bratislava")
    actions = plan(ROASTERS, record("failed", 3), {}, [longer])
    assert [(a.kind, a.title) for a in actions] == [("create", TITLE), ("close", longer["title"])]


def test_gh_gets_the_name_as_one_argument():
    assert gh_args(Action("create", None, TITLE, "body")) == [
        "issue", "create", "--title", TITLE, "--body", "body", "--label", "bug", "--label", "scraper",
    ]  # fmt: skip
    assert gh_args(Action("update", 7, TITLE, "body")) == ["issue", "edit", "7", "--body", "body"]
    assert gh_args(Action("close", 7, TITLE, "why")) == ["issue", "close", "7", "--comment", "why"]


def test_a_failed_gh_call_is_reported_and_the_rest_still_run(monkeypatch, capsys):
    calls = []

    def fake_run(command, **kwargs):
        calls.append(command)
        return subprocess.CompletedProcess(command, 1 if "1" in command else 0)

    monkeypatch.setattr(subprocess, "run", fake_run)
    assert apply([Action("close", 1, TITLE, "why"), Action("close", 2, "Roaster health: B", "why")]) == 1
    assert [command[3] for command in calls] == ["1", "2"]
    assert f"::error::Could not close the issue '{TITLE}'" in capsys.readouterr().out


@pytest.mark.parametrize("dry_run", [True, False])
def test_main_reads_issues_and_changes_them_only_without_dry_run(monkeypatch, tmp_path, capsys, dry_run):
    (tmp_path / "data").mkdir()
    (tmp_path / "roasters.yaml").write_text(json.dumps({"roasters": ROASTERS}))
    (tmp_path / "data/scrape_status.yaml").write_text(json.dumps(record("failed", 3)))
    (tmp_path / "data/products.yaml").write_text("{}")
    calls = []

    def fake_run(command, **kwargs):
        calls.append(command)
        listing = "list" in command
        return subprocess.CompletedProcess(command, 0 if listing else 1, stdout=b"[]" if listing else None)

    monkeypatch.setattr(roaster_health, "ROOT", tmp_path)
    monkeypatch.setattr(subprocess, "run", fake_run)
    monkeypatch.setattr(sys, "argv", ["roaster_health.py", *(["--dry-run"] if dry_run else [])])
    if dry_run:
        roaster_health.main()
        assert len(calls) == 1
    else:
        with pytest.raises(SystemExit) as failed:
            roaster_health.main()
        assert failed.value.code == 1
        assert [command[2] for command in calls] == ["list", "create"]
    assert "--limit" in calls[0]
    assert f"create {TITLE}" in capsys.readouterr().out
