"""Tests for roaster_health.py: which issues are opened, updated and closed. No network."""

import json
import re
import subprocess
import sys

import pytest

import reporting
import roaster_health
from roaster_health import Action, apply, gh_args, plan

NAME = "Pražiareň O'Žltý"
TITLE = f"Roaster health: {NAME}"
ROASTERS = [{"name": NAME, "slug": "zlty"}]
OK_ENTRY = {"status": "ok"}


def record(status="ok", streak=0, last_run="2026-12-26"):
    return {"zlty": {"name": NAME, "status": status, "consecutive_non_ok": streak, "last_run": last_run}}


def issue(number=7, title=TITLE, body="old text", login="app/github-actions"):
    return {"number": number, "title": title, "body": body, "author": {"login": login}}


def incomplete(*fields):
    return {"status": "incomplete", "missing_fields": list(fields)}


def test_threshold_matches_the_scraper():
    assert roaster_health.CONSECUTIVE_NON_OK_ALERT_THRESHOLD == reporting.CONSECUTIVE_NON_OK_ALERT_THRESHOLD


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


def coffees(read, flagged=(), last_seen="2026-12-26"):
    """`read` coffees read in the last run, plus one flagged coffee for each list of missing facts."""
    entries = [{"status": "ok", "url": f"r{i}", "last_seen": last_seen} for i in range(read)]
    return {"zlty": entries + [{"status": "ok", "url": f"f{i}", "last_seen": "2026-12-20", "flagged": list(f)} for i, f in enumerate(flagged)]}


def history(*reads):
    return [{"date": day, "roaster": "zlty", "read": read} for day, read in reads]


def test_opens_an_issue_when_far_fewer_coffees_are_read():
    products = coffees(4, [["price"], ["price", "roast_type"], ["price"]])
    [action] = plan(ROASTERS, record(), products, [], history(("2026-12-01", 10), ("2026-12-26", 4)))
    assert (action.kind, action.title) == ("create", TITLE)
    assert "the coffees that could be read in full are down to 4. There were 10 until 2026-12-25." in action.text
    assert "Most often missing: `price` 3×, `roast_type` 1×." in action.text
    assert "closed when the number recovers, or the higher one is more than 14 days old." in action.text


def test_a_drop_without_missing_facts_says_so():
    [action] = plan(ROASTERS, record(), coffees(4), [], history(("2026-12-01", 10)))
    assert "No page is missing a fact" in action.text


def test_half_of_the_coffees_or_no_history_raises_nothing():
    assert plan(ROASTERS, record(), coffees(5), [], history(("2026-12-01", 10))) == []
    assert plan(ROASTERS, record(), coffees(4), [], []) == []
    other = [dict(row, roaster="iny") for row in history(("2026-12-01", 10))]
    assert plan(ROASTERS, record(), coffees(4), [], other) == []


def test_a_drop_in_a_partly_read_shop_is_reported_the_same_day():
    # Most product pages refused: "partial" (issue #222), and too soon for the three-run rule.
    [action] = plan(ROASTERS, record("partial", 1), coffees(1), [], history(("2026-12-01", 12), ("2026-12-26", 1)))
    assert action.kind == "create"
    assert "(last status: `partial`)" in action.text


def test_a_failed_run_is_not_a_drop():
    failed = history(("2026-12-01", 10), ("2026-12-26", 0))
    unread = coffees(10, last_seen="2026-12-25")
    assert plan(ROASTERS, record("failed", 1), unread, [], failed) == []
    [action] = plan(ROASTERS, record("failed", 3), unread, [], failed)
    assert "non-ok for 3 scrape runs" in action.text

    good_again = [*failed, *history(("2026-12-27", 10))]
    products = coffees(10, last_seen="2026-12-27")
    assert plan(ROASTERS, record(last_run="2026-12-27"), products, [], good_again) == []


@pytest.mark.parametrize(
    ("read", "last_run", "kinds"),
    [(4, "2027-01-08", ["update"]), (4, "2027-01-09", ["close"]), (5, "2026-12-27", ["close"])],
)
def test_drop_issue_closes_when_the_number_recovers_or_the_higher_one_is_old(read, last_run, kinds):
    rows = history(("2026-12-01", 10), ("2026-12-26", 4))
    products = coffees(read, last_seen=last_run)
    assert [a.kind for a in plan(ROASTERS, record(last_run=last_run), products, [issue()], rows)] == kinds


def test_drop_of_a_removed_roaster_only_closes_its_issue():
    [action] = plan([], record(), coffees(4), [issue()], history(("2026-12-01", 10)))
    assert action.kind == "close"
    assert "no longer in `roasters.yaml`" in action.text


def test_updates_the_open_issue_only_when_the_text_changed():
    [update] = plan(ROASTERS, record("failed", 4), {}, [issue()])
    assert (update.kind, update.number) == ("update", 7)
    assert plan(ROASTERS, record("failed", 4), {}, [issue(body=update.text)]) == []


def test_closes_the_issue_when_the_roaster_recovers():
    [action] = plan(ROASTERS, record(), {"zlty": [OK_ENTRY, OK_ENTRY]}, [issue()])
    assert (action.kind, action.number) == ("close", 7)
    assert "Published coffees: 2." in action.text


@pytest.mark.parametrize("streak", [1, 2])
@pytest.mark.parametrize("entries", [[OK_ENTRY], [incomplete("roast_type")]])
def test_open_issue_is_left_alone_below_the_threshold(streak, entries):
    assert plan(ROASTERS, record("failed", streak), {"zlty": entries}, [issue()]) == []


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


@pytest.fixture
def run_main(monkeypatch, tmp_path):
    """Runs main() for a roaster that needs an issue, with a fake `gh`. Returns the exit code, `gh` calls and waits.

    `creates` has one (exit code, issue was created) pair for each `gh issue create`.
    """
    (tmp_path / "data").mkdir()
    (tmp_path / "roasters.yaml").write_text(json.dumps({"roasters": ROASTERS}))
    (tmp_path / "data/scrape_status.yaml").write_text(json.dumps(record("failed", 3)))
    (tmp_path / "data/products.yaml").write_text("{}")

    def run(*args, creates=()):
        results, issues, calls, waits = iter(creates), [], [], []

        def fake_run(command, **kwargs):
            calls.append(command)
            if command[2] == "list":
                return subprocess.CompletedProcess(command, 0, stdout=json.dumps(issues).encode())
            code, created = next(results)
            if created:
                issues.append(issue(body=command[command.index("--body") + 1]))
            return subprocess.CompletedProcess(command, code)

        monkeypatch.setattr(roaster_health, "ROOT", tmp_path)
        monkeypatch.setattr(subprocess, "run", fake_run)
        monkeypatch.setattr(roaster_health.time, "sleep", waits.append)
        monkeypatch.setattr(sys, "argv", ["roaster_health.py", *args])
        try:
            roaster_health.main()
            code = 0
        except SystemExit as stop:
            code = stop.code
        return code, calls, waits

    return run


def test_dry_run_only_reads_the_issues(run_main, capsys):
    code, calls, waits = run_main("--dry-run")
    assert (code, [command[2] for command in calls], waits) == (0, ["list"], [])
    assert "--limit" in calls[0]
    assert f"create {TITLE}" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("creates", "commands", "waits", "code", "annotations"),
    [
        pytest.param([(0, True)], ["list", "create"], [], 0, [], id="works at once"),
        pytest.param([(1, False), (0, True)], ["list", "create"] * 2, [10], 0, ["warning"], id="fails once"),
        pytest.param([(1, True)], ["list", "create", "list"], [10], 0, ["warning"], id="error, but the issue was created"),
        pytest.param([(1, False)] * 2, ["list", "create"] * 2, [10], 1, ["warning", "error"], id="fails twice"),
    ],
)
def test_main_tries_a_failed_change_once_more(run_main, capsys, creates, commands, waits, code, annotations):
    result, calls, waited = run_main(creates=creates)
    assert ([command[2] for command in calls], waited, result) == (commands, waits, code)
    assert re.findall(r"^::(\w+)::Could not create", capsys.readouterr().out, re.M) == annotations
