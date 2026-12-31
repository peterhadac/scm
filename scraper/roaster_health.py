"""Keep one open GitHub issue per roaster that needs attention (issues #28, #338, #341).

    uv run --directory scraper python roaster_health.py [--dry-run]

scrape.yml runs this after the scrape. plan() decides from the scraped data and
the open issues; apply() does it with the `gh` CLI. If a change fails, both run
once more. `--dry-run` only reads the issues and prints what would change.
"""

import argparse
import json
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from typing import NamedTuple

import yaml

from data_quality import DROP_WINDOW_DAYS, FACTS, find_drop, load_history
from reporting import CONSECUTIVE_NON_OK_ALERT_THRESHOLD

ROOT = Path(__file__).resolve().parent.parent
TITLE_PREFIX = "Roaster health: "
LABELS = ("bug", "scraper")
# How `gh ... --json author` names github-actions[bot].
BOT_LOGIN = "app/github-actions"
RETRY_WAIT_SECONDS = 10


class Action(NamedTuple):
    kind: str  # "create", "update" or "close"
    number: int | None
    title: str
    text: str  # the issue body, or the closing comment


def describe_problem(name, record, entries, history):
    """The issue body for a roaster that needs attention, else None. `history` is its quality_history.csv rows."""
    status, streak = record["status"], record["consecutive_non_ok"]
    counts = Counter(entry.get("status") for entry in entries)
    drop = find_drop(history, entries, record["last_run"]) if status in ("ok", "partial") and history else None
    closes = "when the roaster reads `ok` and has published coffees"
    if streak >= CONSECUTIVE_NON_OK_ALERT_THRESHOLD:
        problem = (
            f"Roaster **{name}** has been non-ok for {streak} scrape runs in a row (last status: `{status}`). "
            "Check whether it needs `scraper: playwright`, has a dead `scrape_url`, "
            "or should be removed from `roasters.yaml`."
        )
    elif status == "ok" and not counts["ok"]:
        missing = Counter(
            field
            for entry in entries
            if entry.get("status") == "incomplete"
            for field in entry.get("missing_fields") or []
        )
        problem = (
            f"Roaster **{name}** was read without errors (last status: `ok`), but none of its coffees are published. "
            f"Incomplete entries: {counts['incomplete']}"
        )
        if missing:
            problem += f" (most often missing: {', '.join(f'`{f}` {n}×' for f, n in missing.most_common(3))})"
        problem += "."
        if counts["unclear"]:
            problem += f" Unclear entries: {counts['unclear']}."
    elif drop:
        now, high, day = drop
        missing = Counter({fact: now[f"missing_{fact}"] for fact in FACTS if now[f"missing_{fact}"]})
        problem = (
            f"Roaster **{name}** was read (last status: `{status}`), but the coffees that could be "
            f"read in full are down to {now['read']}. There were {high} until {day}. "
        )
        if missing:
            problem += f"Most often missing: {', '.join(f'`{f}` {n}×' for f, n in missing.most_common(3))}."
        else:
            problem += "No page is missing a fact, so pages may not have loaded or coffees may be gone from the shop."
        closes = f"when the number recovers, or the higher one is more than {DROP_WINDOW_DAYS} days old"
    else:
        return None
    return (
        f"{problem}\n\nSee `data/scrape_status.yaml` and `data/products.yaml`. "
        f"This text is updated after each scrape, and the issue is closed {closes}."
    )


def plan(roasters, status, products, issues, history=()):
    """Compare the data with the open issues and return the list of Actions."""
    issues = [i for i in issues if i["title"].startswith(TITLE_PREFIX) and i["author"]["login"] == BOT_LOGIN]
    actions = []
    for roaster in roasters:
        name, slug = roaster["name"], roaster["slug"]
        record = status.get(slug)
        if not record:  # not scraped yet, so nothing is known about it
            continue
        title = TITLE_PREFIX + name
        entries = products.get(slug) or []
        body = describe_problem(name, record, entries, [row for row in history if row["roaster"] == slug])
        existing = [i for i in issues if i["title"] == title]
        if body and not existing:
            actions.append(Action("create", None, title, body))
        for issue in existing:
            if body and issue["body"] != body:
                actions.append(Action("update", issue["number"], title, body))
            elif not body and record["status"] == "ok":  # one or two non-ok runs are no recovery
                published = sum(entry.get("status") == "ok" for entry in entries)
                comment = f"Closing: the last scrape read {name} without errors. Published coffees: {published}."
                actions.append(Action("close", issue["number"], title, comment))

    tracked = {TITLE_PREFIX + roaster["name"] for roaster in roasters}
    for issue in issues:
        if issue["title"] not in tracked:
            comment = "Closing: this roaster is no longer in `roasters.yaml`."
            actions.append(Action("close", issue["number"], issue["title"], comment))
    return actions


def gh_args(action):
    if action.kind == "create":
        labels = [arg for label in LABELS for arg in ("--label", label)]
        return ["issue", "create", "--title", action.title, "--body", action.text, *labels]
    if action.kind == "update":
        return ["issue", "edit", str(action.number), "--body", action.text]
    return ["issue", "close", str(action.number), "--comment", action.text]


def apply(actions, level="error"):
    """Run every action, even after one fails. Returns the number of failures, each annotated as `level`."""
    failures = 0
    for action in actions:
        if subprocess.run(["gh", *gh_args(action)], check=False).returncode:
            failures += 1
            print(f"::{level}::Could not {action.kind} the issue '{action.title}'")
    return failures


def fetch_open_issues():
    # shortcut: reads at most 1000 open issues, raise the limit if the repo gets near that.
    command = ["gh", "issue", "list", "--state", "open", "--limit", "1000", "--json", "number,title,body,author"]
    return json.loads(subprocess.run(command, check=True, stdout=subprocess.PIPE).stdout)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="print the actions without doing them")
    args = parser.parse_args()

    # A missing file must stop the step: read as empty, it would open or close issues wrongly.
    roasters, status, products = (
        yaml.safe_load((ROOT / path).read_text())
        for path in ("roasters.yaml", "data/scrape_status.yaml", "data/products.yaml")
    )
    history = load_history(ROOT / "data" / "quality_history.csv")
    for attempt, level in ((1, "warning"), (2, "error")):
        # Plan again from fresh issues: GitHub can answer with an error and still have made the change.
        actions = plan(roasters["roasters"], status, products, fetch_open_issues(), history)
        for action in actions:
            number = f"#{action.number} " if action.number else ""
            print(f"{action.kind} {number}{action.title}\n{action.text}\n", flush=True)
        if not actions:
            print("Nothing to change")
        if args.dry_run or not apply(actions, level):
            return
        if attempt == 1:
            print(f"Trying once more in {RETRY_WAIT_SECONDS} seconds", flush=True)
            time.sleep(RETRY_WAIT_SECONDS)
    sys.exit(1)


if __name__ == "__main__":
    main()
