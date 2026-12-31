"""Record how many coffees each scrape could read, and notice when that drops (issue #341).

    uv run --directory scraper python data_quality.py

scrape.yml runs this after the scrape. It updates data/quality_history.csv and shows
the totals in the run's summary; roaster_health.py uses find_drop() for its issues.
"""

import csv
import os
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
HISTORY_PATH = ROOT / "data" / "quality_history.csv"

# Every fact that `flagged` or `missing_fields` can name (see data/products.schema.yaml).
FACTS = ("origin", "roast_type", "weight_g", "price", "is_coffee", "product_page", "implausible_price", "error")
COUNTS = ("read", "flagged", "incomplete", "unclear", *(f"missing_{fact}" for fact in FACTS))
COLUMNS = ("date", "roaster", *COUNTS)

DROP_WINDOW_DAYS = 14
# Same limits as the scraper's mass-delist guard (MASS_DELIST_GUARD_*).
DROP_FRACTION = 0.5
DROP_MIN_COFFEES = 3


def count(entries, run_date):
    """One roaster's numbers, by product URL: a coffee sold in both roasts has two entries.

    Only `read` is about this run. An entry whose page can't be read, loaded or found
    any more stays `ok`, but it is flagged or its last_seen stops moving. One
    published without its roast type isn't read in full, so only that gap counts.
    """
    urls = defaultdict(set)
    for entry in entries:
        if entry["status"] != "ok":
            urls[entry["status"]].add(entry["url"])
        elif entry.get("flagged"):
            urls["flagged"].add(entry["url"])
        elif entry["last_seen"] == run_date and not entry.get("missing_fields"):
            urls["read"].add(entry["url"])
        for fact in entry.get("flagged") or entry.get("missing_fields") or []:
            urls[f"missing_{fact}"].add(entry["url"])
    return {column: len(urls[column]) for column in COUNTS}


def last_run(status):
    """The date of the newest run and the slugs of the roasters it processed."""
    run_date = max(record["last_run"] for record in status.values())
    return run_date, sorted(slug for slug, record in status.items() if record["last_run"] == run_date)


def add_run(history, status, products):
    """The history plus a row for each roaster whose numbers changed.

    Rows from an earlier run on the same day are replaced.
    """
    run_date, slugs = last_run(status)
    rows = [row for row in history if row["date"] != run_date or row["roaster"] not in slugs]
    latest = {row["roaster"]: row for row in rows}
    for slug in slugs:
        row = {"date": run_date, "roaster": slug, **count(products.get(slug) or [], run_date)}
        if slug not in latest or any(row[column] != latest[slug][column] for column in COUNTS):
            rows.append(row)
    return rows


def find_drop(rows, entries, run_date):
    """(numbers now, higher count, its last day) if far fewer coffees are read than lately, else None.

    `rows` is one roaster's history. A row holds until the day before the next one,
    because only changes are recorded.
    """
    now = count(entries, run_date)
    today = date.fromisoformat(run_date)
    ends = [date.fromisoformat(row["date"]) for row in rows[1:]] + [today]
    # strict=False: a roaster without history has no rows but one end.
    held = [(row["read"], end - timedelta(days=1)) for row, end in zip(rows, ends, strict=False)]
    recent = [(read, day) for read, day in held if (today - day).days <= DROP_WINDOW_DAYS]
    high, day = max(recent, default=(0, today))
    if now["read"] < high * DROP_FRACTION and high - now["read"] >= DROP_MIN_COFFEES:
        return now, high, day.isoformat()
    return None


def summarize(before, after, status):
    """Markdown table of the run's totals, and the change since the same roasters' previous numbers."""
    run_date, slugs = last_run(status)

    def totals(history):
        latest = {row["roaster"]: row for row in history}
        return {column: sum(latest[slug][column] for slug in slugs if slug in latest) for column in COUNTS}

    now, previous = totals(after), totals(before)
    lines = [f"## Coffees in the {run_date} scrape", "", "| | Coffees | Change since the previous run |", "| --- | --- | --- |"]
    for column in COUNTS:
        fact = column.removeprefix("missing_")
        label = column.capitalize() if fact == column else f"Missing `{fact}`"
        change = f"{now[column] - previous[column]:+d}" if before else "–"
        lines.append(f"| {label} | {now[column]} | {change} |")
    return "\n".join(lines) + "\n"


def load_history(path=HISTORY_PATH):
    """The rows of quality_history.csv, oldest first. Empty before the first run."""
    if not path.exists():
        return []
    with open(path, newline="", encoding="utf-8") as file:
        return [{**row, **{column: int(row.get(column) or 0) for column in COUNTS}} for row in csv.DictReader(file)]


def save_history(rows, path=HISTORY_PATH):
    with open(path, "w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    status, products = (
        yaml.safe_load((ROOT / "data" / name).read_text(encoding="utf-8"))
        for name in ("scrape_status.yaml", "products.yaml")
    )
    before = load_history(HISTORY_PATH)
    after = add_run(before, status, products)
    if after != before:
        save_history(after, HISTORY_PATH)
    summary = summarize(before, after, status)
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
            file.write("\n" + summary)


if __name__ == "__main__":
    main()
