"""Tell people how a run went: health records, GitHub annotations and summary, the flagged report."""

import os
import re
from datetime import date, timedelta

# A roaster whose scrape_status has been non-"ok" for this many consecutive
# runs (see data/scrape_status.yaml, issue #28) is past "one flaky week" and
# into "a human needs to look at this" territory — scrape.yml's escalation
# step opens/comments on a GitHub issue once a roaster crosses this.
CONSECUTIVE_NON_OK_ALERT_THRESHOLD = 3

# One-line human-readable gloss per non-ok roaster-level scrape_status, used
# in both the $GITHUB_STEP_SUMMARY table and the ::warning:: annotations
# (issue #28) — kept next to the status values themselves (see
# discover_product_urls / process_roaster) so the two don't drift apart.
ROASTER_STATUS_NOTES = {
    "failed": "listing page unreachable, or the roaster timed out or crashed — existing data kept, last_seen frozen",
    "needs_js": "looks JS-rendered (or crawl found 0 products) — existing data kept",
    "partial": "a listing or most product pages couldn't be read this run — some entries may be stale",
    "suspect": "clean-looking discovery would drop most known products — kept prior entries, verify manually",
}

# How long a published coffee stays up on its last good facts once its page can
# no longer be read, counted from the last good read. The site's table marks a
# row as stale at the same age.
FLAGGED_GRACE_DAYS = 21

# GitHub rejects an issue body over 65,536 characters.
MAX_REPORT_CHARS = 60_000


def one_line(text):
    """A shop's text on one line and without backticks, so it can't end the code formatting it is shown in."""
    return " ".join(text.replace("`", "'").split())


def flagged_gaps(entry):
    """What the rules couldn't read for this entry; empty when nothing is flagged."""
    return entry.get("flagged") or entry.get("missing_fields") or []


GAP_LABELS = {
    "origin": "origin", "roast_type": "roast type", "weight_g": "weight", "price": "price",
    "is_coffee": "whether it is coffee", "implausible_price": "a believable price per 100 g", "product_page": "a product on the page", "error": "anything (the rules crashed)",
}


BLEND_NAME_RE = re.compile(r"\b(?:blend|zmes)\b", re.IGNORECASE)
# In data/checked_pages.yaml: the page names one country for a coffee called a blend. Not a gap, so not in GAP_LABELS.
ONE_ORIGIN = "one_origin"


def build_flagged_report(products, roasters, known_urls=frozenset(), checked=None):
    """Markdown list of every page the rules couldn't fully read, or "" when there is none.

    Becomes one GitHub issue per run (scrape.yml). `known_urls` were flagged before this run.
    Coffees that stay on the site without their roast type come last, on their own.
    Published coffees called a blend but read with one origin come first, so that the cut never drops them.
    `checked` (data/checked_pages.yaml) holds what somebody has confirmed on a page: those are only counted.
    """
    checked = checked or {}
    hidden, shown, left_out = {}, {}, set()  # roaster name -> {url: line}
    blends = {}  # url -> line
    for roaster in sorted(roasters, key=lambda r: r["name"].lower()):
        for entry in products.get(roaster["slug"], []):
            gaps = flagged_gaps(entry)
            # Code formatting keeps a shop's text from mentioning GitHub users or breaking the list.
            name = one_line(entry.get("name") or entry["url"])
            published = entry.get("status") == "ok"
            if published and entry["origin"] != "Blend" and BLEND_NAME_RE.search(name):
                if ONE_ORIGIN not in checked.get(entry["url"], ()):
                    blends[entry["url"]] = f"- [`{name}`]({entry['url']}) ({roaster['name']}): {entry['origin']}"
                elif not gaps:
                    left_out.add(entry["url"])
            if not gaps:
                continue
            # `flagged`: a coffee about to leave the site is always listed.
            if not entry.get("flagged") and set(gaps) <= set(checked.get(entry["url"], ())):
                left_out.add(entry["url"])
                continue
            stays = published and gaps == ["roast_type"]
            until = ""
            if published and entry.get("flagged"):
                last_day = date.fromisoformat(entry["last_seen"]) + timedelta(days=FLAGGED_GRACE_DAYS)
                until = f" ({'shown with its last known roast' if stays else 'still on the site'} until {last_day.isoformat()})"
            missing = ", ".join(GAP_LABELS.get(g, g) for g in gaps)
            lines = (shown if stays else hidden).setdefault(roaster["name"], {})
            lines.setdefault(entry["url"], f"- [`{name}`]({entry['url']}): {missing}{until}")

    def section(title, lines_by_roaster):
        new_lines, known_lines = [], []
        for roaster_name, lines in lines_by_roaster.items():
            new = sorted(line for url, line in lines.items() if url not in known_urls)
            known = sorted(line for url, line in lines.items() if url in known_urls)
            if new:
                new_lines.append(f"#### {roaster_name}\n\n" + "\n".join(new))
            if known:
                summary = f"<summary>{roaster_name} ({len(known)})</summary>"
                known_lines.append(f"<details>{summary}\n\n" + "\n".join(known) + "\n\n</details>")
        count = sum(map(len, lines_by_roaster.values()))
        return (
            f"## {title} ({count})\n\n### New since the last run\n\n" + ("\n\n".join(new_lines) or "Nothing new.")
            + ("\n\n### Flagged before\n\n" + "\n\n".join(known_lines) if known_lines else "")
        )

    if not hidden and not shown and not blends:
        return ""
    total = sum(len(lines) for group in (hidden, shown) for lines in group.values())
    body = "\n\n".join([
        f"{total} pages where the extraction rules could not find every fact. Each line says what is missing.",
        "To fix one, follow `docs/improving-extraction-rules.md`. If the page really doesn't state the fact, "
        "add it to `data/checked_pages.yaml`. The next run replaces this issue.",
        *([f"{len(left_out)} more pages are in that file and left out here."] if left_out else []),
        *([
            f"## Called a blend, but with one origin ({len(blends)})",
            "These are on the site, but a rule may have read only part of the composition. If the page names one "
            f"country for the whole coffee, add it to `data/checked_pages.yaml` as `{ONE_ORIGIN}`.",
            "\n".join(blends.values()),
        ] if blends else []),
        *([section("Off the site, or leaving it", hidden)] if hidden else []),
        *([section('On the site, as "Roast not stated"', shown)] if shown else []),
    ])
    if len(body) > MAX_REPORT_CHARS:
        cut = body[:MAX_REPORT_CHARS].rsplit("\n", 1)[0]
        missing = total + len(blends) - cut.count("\n- [")
        body = cut + f"\n\nThe list is cut here because it is too long for one issue: {missing} more pages are not shown."
    return body + "\n"


def list_entries(entries, today):
    """Lines showing what one roaster's entries say, to compare with its shop: coffees, then flagged pages."""
    coffees, flagged, not_products = [], [], 0
    for e in entries:
        if e["status"] == "not_a_product":
            not_products += 1
        # No "::error::" at the start of the line, which GitHub Actions would obey.
        name = one_line(e.get("name") or "").lstrip(": ") or "-"
        # A roaster stays `ok` while some of its pages can't be fetched, so each kept entry says so itself.
        old = f" | not read this time, last read {e['last_seen']}" if e["last_seen"] < today else ""
        if e["status"] == "ok":
            origin = e.get("origin") or "-"
            if origin == "Blend":
                origin += f" ({', '.join(e.get('blend_origins') or ['-'])})"
            sizes = ", ".join(
                f"{p['price']:.2f} €/{p['weight_g']} g" + (f" ({one_line(p['variant'])})" if p.get("variant") else "")
                for p in e["packaging"]
            )
            facts = (name, origin, e.get("process"), e.get("roast_type"), sizes, e.get("stock_status"), e["url"])
            coffees.append(" | ".join(fact or "-" for fact in facts) + old)
        # A published coffee can be flagged too: its roast isn't stated, or its facts are from an earlier run.
        if gaps := flagged_gaps(e):
            missing = ", ".join(GAP_LABELS.get(g, g) for g in gaps)
            flagged.append(f"{name} | missing: {missing} | {e['url']}{old}")
    return [
        *coffees,
        f"Flagged: {len(flagged)}",
        *flagged,
        f"Not a product: {not_products}",
    ]


def build_scrape_status_records(statuses_by_slug, today, previous=None, products_by_slug=None):
    """Merge this run's per-roaster statuses into the persisted health record.

    Issue #28. `statuses_by_slug` is {slug: {"name": ..., "status": ...}}
    for roasters actually processed THIS run — a roaster skipped this run
    (e.g. `--only`) keeps whatever record `previous` already has for it
    untouched, since consecutive-run tracking has nothing new to say about
    a roaster that wasn't run at all.

    `consecutive_non_ok` increments on any non-"ok" status (failed,
    needs_js, partial all count — every one of them means "the site wasn't
    cleanly readable this run") and resets to 0 the moment a roaster comes
    back "ok".

    `products_by_slug` is {slug: list of product entries} for the same
    roasters — used to include product count and URLs in the status record.
    """
    previous = previous or {}
    records = {slug: dict(record) for slug, record in previous.items()}
    for slug, info in statuses_by_slug.items():
        status = info["status"]
        prior = previous.get(slug) or {}
        prior_streak = prior.get("consecutive_non_ok", 0) if isinstance(prior, dict) else 0
        consecutive_non_ok = 0 if status == "ok" else prior_streak + 1

        # Include product count and URLs in the status record
        product_entries = products_by_slug.get(slug, []) if products_by_slug else []
        product_count = len(product_entries)
        product_urls = [p["url"] for p in product_entries if p.get("url")]

        # For failed/needs_js/partial status, preserve prior product URLs if no new data
        if status in ("failed", "needs_js", "partial") and slug in previous:
            prior_urls = previous[slug].get("product_urls", [])
            if prior_urls:
                product_urls = prior_urls
            # Also preserve the previous product count for failed roasters
            prior_count = previous[slug].get("product_count", 0)
            if prior_count > 0:
                product_count = prior_count

        records[slug] = {
            "name": info.get("name", slug),
            "status": status,
            "last_run": today,
            "consecutive_non_ok": consecutive_non_ok,
            "product_count": product_count,
            "product_urls": product_urls,
        }
    return records


def write_github_step_summary(statuses_by_slug, summary_path=None, records=None):
    """Append a roaster-health Markdown table to $GITHUB_STEP_SUMMARY.

    Issue #28, suggested fix 1. `summary_path` defaults to reading the
    GITHUB_STEP_SUMMARY env var — only set inside a GitHub Actions job step,
    so running this locally (or from a test that doesn't pass a path) is a
    silent no-op, not an error.

    `records` is the full scrape_status.yaml data (keyed by slug) and is used
    to include product count and URLs in the summary.
    """
    if summary_path is None:
        summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary_path:
        return
    lines = ["## Scrape run health", "", "| Roaster | Status | Products | Note |", "| --- | --- | --- | --- |"]
    for slug in sorted(statuses_by_slug, key=lambda s: statuses_by_slug[s]["name"].lower()):
        info = statuses_by_slug[slug]
        status = info["status"]
        note = ROASTER_STATUS_NOTES.get(status, "") if status != "ok" else ""
        # Get product count from records if available
        product_count = 0
        if records and slug in records:
            product_count = records[slug].get("product_count", 0)
        lines.append(f"| {info['name']} | {status} | {product_count} | {note} |")
    with open(summary_path, "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    # Add product URLs section
    lines = ["", "## Product URLs by Roaster", ""]
    for slug in sorted(statuses_by_slug, key=lambda s: statuses_by_slug[s]["name"].lower()):
        if records and slug in records:
            record = records[slug]
            name = record.get("name", slug)
            product_urls = record.get("product_urls", [])
            if product_urls:
                lines.append(f"### {name}")
                for url in product_urls:
                    lines.append(f"- {url}")
                lines.append("")
    with open(summary_path, "a", encoding="utf-8") as f:
        f.write("\n".join(lines))


def write_entries_summary(lines):
    """Append the lists a trial printed to $GITHUB_STEP_SUMMARY, in a code block; does nothing outside GitHub Actions."""
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path and lines:
        with open(summary_path, "a", encoding="utf-8") as f:
            f.write("\n\n## What was read\n\n```text\n" + "\n".join(lines) + "\n```\n")


def emit_warning_annotations(statuses_by_slug):
    """Print a GitHub Actions ``::warning::`` line per non-"ok" roaster.

    Issue #28, suggested fix 1. Workflow-command syntax per GitHub's docs:
    a line of the exact form ``::warning::<message>`` printed to stdout is
    picked up by the Actions runner and surfaced on the run's summary page
    and in the checks UI — plain stdout noise everywhere else (local runs,
    pytest), so this is safe to always call.
    """
    for slug in sorted(statuses_by_slug, key=lambda s: statuses_by_slug[s]["name"].lower()):
        info = statuses_by_slug[slug]
        if info["status"] != "ok":
            print(f"::warning::Roaster '{info['name']}' has status '{info['status']}'")


def escalate_repeated_failures(records, threshold=CONSECUTIVE_NON_OK_ALERT_THRESHOLD):
    """Print a distinct ``::error::`` annotation for any roaster stuck non-ok.

    Issue #28, suggested fix 3. `records` is the FULL merged
    data/scrape_status.yaml content (see build_scrape_status_records), not
    just this run's statuses — a roaster's streak can cross `threshold` even
    in a run where it wasn't reprocessed at all (e.g. `--only`), so every
    persisted record is checked, not only ones touched this run.

    Deliberately just an annotation, not a GitHub API call: actually
    opening/commenting on an issue needs a GITHUB_TOKEN and gh/API calls,
    which belongs in scrape.yml (workflow level) reading this function's
    output/data/scrape_status.yaml, not inside the scraper itself.
    """
    for slug in sorted(records, key=lambda s: str(records[s].get("name", s)).lower()):
        record = records[slug]
        if not isinstance(record, dict):
            continue
        streak = record.get("consecutive_non_ok", 0)
        if streak >= threshold:
            name = record.get("name", slug)
            status = record.get("status", "?")
            product_count = record.get("product_count", 0)
            print(
                f"::error::Roaster '{name}' has been non-ok for {streak} "
                f"consecutive runs (current status: '{status}', {product_count} products) — needs "
                "attention (scraper: playwright? dead scrape_url? delisted?)"
            )
