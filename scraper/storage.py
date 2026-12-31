"""Load, validate and save the scraper's files: roasters.yaml and everything in data/ it writes."""

import csv
from datetime import date
from pathlib import Path

import jsonschema
import yaml

from normalize import _UniqueKeyLoader

ROOT = Path(__file__).resolve().parent.parent
ROASTERS_PATH = ROOT / "roasters.yaml"
ROASTERS_SCHEMA_PATH = ROOT / "roasters.schema.yaml"
CHECKED_PAGES_PATH = ROOT / "data" / "checked_pages.yaml"
PRODUCTS_PATH = ROOT / "data" / "products.yaml"
SCHEMA_PATH = ROOT / "data" / "products.schema.yaml"
STATUS_PATH = ROOT / "data" / "scrape_status.yaml"
STATUS_SCHEMA_PATH = ROOT / "data" / "scrape_status.schema.yaml"
HISTORY_PATH = ROOT / "data" / "price_history.csv"


def load_roasters_schema(path=ROASTERS_SCHEMA_PATH):
    return yaml.safe_load(path.read_text())


ROASTERS_SCHEMA = load_roasters_schema()


def load_roasters(path=ROASTERS_PATH):
    """Load and validate roasters.yaml against roasters.schema.yaml.

    roasters.yaml is hand-edited config, not scraped data, so a malformed
    entry (most commonly a new roaster added without metadata.city, which
    would otherwise silently fall into the map's "not on the map yet" list)
    fails the run immediately rather than limping through with bad data.
    """
    data = yaml.load(path.read_text(), _UniqueKeyLoader)
    jsonschema.validate(data, ROASTERS_SCHEMA, format_checker=jsonschema.FormatChecker())
    return data["roasters"]


def load_checked_pages(path=CHECKED_PAGES_PATH):
    """{url: facts somebody has checked the page doesn't state}. Edited by hand."""
    checked = (yaml.load(path.read_text(), _UniqueKeyLoader) if path.exists() else None) or {}
    if not isinstance(checked, dict) or not all(isinstance(facts, list) for facts in checked.values()):
        raise ValueError(f"{path.name} must map each page to a list of facts")
    return checked


def load_products(path=PRODUCTS_PATH):
    if not path.exists():
        return {}
    data = yaml.load(path.read_text(), _UniqueKeyLoader) or {}
    # PyYAML's implicit resolver parses an unquoted "2026-07-04" scalar back
    # into a datetime.date object, not the str this pipeline stores it as —
    # coerce it back at the load boundary so every caller sees a plain string.
    if isinstance(data, dict):
        for entries in data.values():
            if isinstance(entries, list):
                for entry in entries:
                    if isinstance(entry, dict) and isinstance(entry.get("last_seen"), date):
                        entry["last_seen"] = entry["last_seen"].isoformat()
    return data


def save_products(products, path=PRODUCTS_PATH):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(products, allow_unicode=True, sort_keys=True) or "")


def load_scrape_status(path=STATUS_PATH):
    """Load data/scrape_status.yaml: {roaster slug: {name, status, last_run, consecutive_non_ok}}.

    Issue #28. Same YAML-date round-trip coercion as load_products() — an
    unquoted "2026-07-04" `last_run` scalar parses back as a datetime.date,
    not the str this pipeline stores it as.
    """
    if not path.exists():
        return {}
    data = yaml.load(path.read_text(), _UniqueKeyLoader) or {}
    if isinstance(data, dict):
        for record in data.values():
            if isinstance(record, dict) and isinstance(record.get("last_run"), date):
                record["last_run"] = record["last_run"].isoformat()
    jsonschema.validate(data, STATUS_SCHEMA, format_checker=jsonschema.FormatChecker())
    return data


def save_scrape_status(records, path=STATUS_PATH):
    """Write data/scrape_status.yaml. Same dump style as save_products()
    (sorted keys, allow_unicode) for consistency between the two committed
    artifacts."""
    jsonschema.validate(records, STATUS_SCHEMA, format_checker=jsonschema.FormatChecker())
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(records, allow_unicode=True, sort_keys=True) or "")


# data/price_history.csv (issue #41): append-only price time series, one row
# per (date, roaster, url, weight_g, variant, roast_type) observation,
# appended only when that tier's price differs from the last row already recorded for it.
# `variant` disambiguates two tiers that legitimately share a weight (e.g.
# whole bean vs ground) — "" for every tier that doesn't have one, so old
# rows (written before this column existed) resolve to the same "" key via
# `row.get("variant") or ""` below. `roast_type` is filled in only for a URL
# whose entries were split by roast type (see normalize_products) — those
# share url/weight/variant and may be priced differently; "" everywhere else,
# so rows older than this column keep their key too. Chosen over
# reconstructing history from git commits of products.yaml: the CSV is self-contained (survives history
# rewrites, needs no git at read time), append-only (a run without changes
# appends nothing), and directly loadable by pandas/a
# future chart component. Assortment history isn't duplicated here — a
# product's first/last appearance is already derivable from this file's
# first row / products.yaml's presence.
PRICE_HISTORY_COLUMNS = (
    "date", "roaster", "url", "weight_g", "price", "name", "variant", "roast_type", "correction",
)


def load_last_known_prices(path=HISTORY_PATH):
    """Last recorded price per (roaster, url, weight_g, variant, roast_type) key — later rows win.

    Malformed rows (hand-edited file, interrupted write) are skipped rather
    than fatal: worst case a price is re-recorded once, which a later read
    de-duplicates naturally by last-wins.
    """
    if not path.exists():
        return {}
    last = {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            try:
                key = (
                    row["roaster"],
                    row["url"],
                    int(row["weight_g"]),
                    row.get("variant") or "",
                    row.get("roast_type") or "",
                )
                last[key] = float(row["price"])
            except (KeyError, TypeError, ValueError):
                continue
    return last


def build_price_history_rows(products, today, last_known, corrected_urls=frozenset()):
    """Rows to append this run: every ok tier whose price is new or changed.

    Only `ok` entries contribute — an incomplete tier's null price isn't an
    observation, and not_a_product entries have no price at all. Sorted for
    a deterministic file regardless of roaster completion order.

    At most one row per key per run. An entry can carry several tiers with the
    same key but different prices (a unit price misread as a pack price, or
    data older than _deduplicate_packaging); comparing each of them to the
    last recorded price would append a row on every run, forever. If the last
    recorded price is still one of them, nothing changed; otherwise the first
    tier is recorded, which is also the one the site displays.

    A URL in `corrected_urls` was last read by the old AI extraction, was on sale
    but not published, or was first seen at a roaster we couldn't read for a while, so a different or first price is a corrected reading,
    not a price change or a new coffee. `correction` tells the site not to report
    it as one. The same goes for a pack recorded per roast type whose page states
    no roast type any more, and for a pack whose old label is gone: it was renamed.
    """
    split_before = {key[:4] for key in last_known if key[4]}
    rows = []
    for slug in sorted(products):
        roast_types_by_url = {}
        for entry in products[slug]:
            roast_types_by_url.setdefault(entry["url"], set()).add(entry.get("roast_type"))

        observations = {}  # key -> (entry, [price, ...])
        for entry in products[slug]:
            if entry.get("status") != "ok":
                continue
            url = entry["url"]
            is_split = len(roast_types_by_url[url]) > 1
            roast_type = (entry.get("roast_type") or "") if is_split else ""
            for tier in entry.get("packaging", []):
                key = (slug, url, tier["weight_g"], tier.get("variant") or "", roast_type)
                observations.setdefault(key, (entry, []))[1].append(tier["price"])

        labels = {key[:4] for key in observations}
        renamed = {key[:3] for key in last_known if key[:4] not in labels}
        for key, (entry, prices) in observations.items():
            # A split URL's older rows were recorded without a roast type.
            last_price = last_known.get(key, last_known.get((*key[:4], "")))
            if last_price in prices:
                continue
            lost_roast = last_price is None and not entry.get("roast_type") and key[:4] in split_before
            renamed_pack = last_price is None and key[:3] in renamed
            _, url, weight_g, variant, roast_type = key
            rows.append(
                {
                    "date": today,
                    "roaster": slug,
                    "url": url,
                    "weight_g": weight_g,
                    "price": prices[0],
                    "name": entry.get("name", ""),
                    "variant": variant,
                    "roast_type": roast_type,
                    "correction": "1" if url in corrected_urls or lost_roast or renamed_pack else "",
                }
            )
    return rows


def append_price_history(rows, path=HISTORY_PATH):
    """Append observation rows, creating the file with a header if absent."""
    if not rows:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    write_header = not path.exists()
    with open(path, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=PRICE_HISTORY_COLUMNS)
        if write_header:
            writer.writeheader()
        writer.writerows(rows)


def load_schema(path=SCHEMA_PATH):
    return yaml.safe_load(path.read_text())


PRODUCT_SCHEMA = load_schema()


def load_status_schema(path=STATUS_SCHEMA_PATH):
    return yaml.safe_load(path.read_text())


STATUS_SCHEMA = load_status_schema()


def validate_entry(entry):
    """Validate one products.yaml entry against data/products.schema.yaml.

    A failure here means normalize_product produced a shape the schema
    doesn't allow — a bug in this module, not bad website content — so it
    raises rather than being caught and swallowed.
    """
    jsonschema.validate(
        {"validation": [entry]},
        PRODUCT_SCHEMA,
        format_checker=jsonschema.FormatChecker(),
    )
