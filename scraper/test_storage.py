"""Tests for storage.py: config and data files, their schemas, and the price history."""

import jsonschema
import pytest
import yaml

import normalize
import storage
from conftest import _listing_roaster


# --- load_products (YAML date round-trip) ------------------------------------


def test_load_products_coerces_yaml_date_back_to_string(tmp_path):
    # An unquoted "2026-07-04" scalar is parsed by PyYAML as a datetime.date,
    # not the str this pipeline stores it as — load_products must undo that.
    path = tmp_path / "products.yaml"
    path.write_text(
        "roaster:\n"
        "- name: Example coffee\n"
        "  url: https://x.sk/a\n"
        "  origin: Ethiopia\n"
        "  process: washed\n"
        "  roast_type: filter\n"
        "  status: ok\n"
        "  last_seen: 2026-07-04\n"
        "  packaging:\n"
        "  - weight_g: 250\n"
        "    price: 10\n"
    )
    data = storage.load_products(path)
    assert data["roaster"][0]["last_seen"] == "2026-07-04"
    assert isinstance(data["roaster"][0]["last_seen"], str)


# --- load_roasters (roasters.schema.yaml validation) -------------------------


def test_load_roasters_accepts_well_formed_entry(tmp_path):
    path = tmp_path / "roasters.yaml"
    path.write_text(
        "roasters:\n"
        "  - name: Example\n"
        "    slug: example\n"
        "    url: https://example.sk/\n"
        "    scrape_url: https://example.sk/\n"
        "    metadata:\n"
        "      city: Bratislava\n"
    )
    roasters = storage.load_roasters(path)
    assert roasters[0]["metadata"]["city"] == "Bratislava"


def test_load_roasters_rejects_entry_missing_city(tmp_path):
    # metadata.city is required (issue: roasters without it silently fell
    # into the map's "not on the map yet" list instead of failing the run).
    path = tmp_path / "roasters.yaml"
    path.write_text(
        "roasters:\n"
        "  - name: Example\n"
        "    slug: example\n"
        "    url: https://example.sk/\n"
        "    scrape_url: https://example.sk/\n"
        "    metadata: {}\n"
    )
    with pytest.raises(jsonschema.ValidationError):
        storage.load_roasters(path)


def test_load_roasters_rejects_entry_missing_metadata(tmp_path):
    path = tmp_path / "roasters.yaml"
    path.write_text(
        "roasters:\n"
        "  - name: Example\n"
        "    slug: example\n"
        "    url: https://example.sk/\n"
        "    scrape_url: https://example.sk/\n"
    )
    with pytest.raises(jsonschema.ValidationError):
        storage.load_roasters(path)


def test_roaster_schema_accepts_new_keys_and_rejects_bad_ones():
    roaster = _listing_roaster(
        slug="x",
        metadata={"city": "Trnava"},
        extra_scrape_urls=["https://x.sk/filter/"],
        accept_delist_before="2026-12-24",
    )
    storage.jsonschema.validate({"roasters": [roaster]}, storage.ROASTERS_SCHEMA)
    for bad in ({"extra_scrape_urls": []}, {"accept_delist_before": "yesterday"}):
        with pytest.raises(storage.jsonschema.ValidationError):
            storage.jsonschema.validate({"roasters": [dict(roaster, **bad)]}, storage.ROASTERS_SCHEMA)


# --- validate_entry -------------------------------------------------------------


def test_validate_entry_accepts_ok_product():
    entry = {
        "name": "Rwanda Kigali",
        "url": "https://x.sk/rwanda/",
        "origin": "Rwanda",
        "process": "washed",
        "roast_type": "filter",
        "status": "ok",
        "last_seen": "2026-07-04",
        "packaging": [{"weight_g": 250, "price": 12.5}],
    }
    storage.validate_entry(entry)  # must not raise


def test_validate_entry_accepts_incomplete_product():
    entry = {
        "name": "House Blend",
        "url": "https://x.sk/house-blend/",
        "origin": None,
        "process": None,
        "roast_type": None,
        "status": "incomplete",
        "missing_fields": ["origin", "roast_type"],
        "last_seen": "2026-07-04",
        "packaging": [{"weight_g": 250, "price": 12.5}],
    }
    storage.validate_entry(entry)  # must not raise


def test_validate_entry_accepts_not_a_product():
    entry = {
        "url": "https://x.sk/kosik/",
        "status": "not_a_product",
        "last_seen": "2026-07-04",
    }
    storage.validate_entry(entry)  # must not raise


def test_validate_entry_rejects_bad_roast_type():
    entry = {
        "name": "Rwanda Kigali",
        "url": "https://x.sk/rwanda/",
        "origin": "Rwanda",
        "process": "washed",
        "roast_type": "cappuccino",  # not a valid enum value
        "status": "ok",
        "last_seen": "2026-07-04",
        "packaging": [{"weight_g": 250, "price": 12.5}],
    }
    with pytest.raises(jsonschema.ValidationError):
        storage.validate_entry(entry)


# --- load_scrape_status / save_scrape_status ---------------------------------


def test_save_and_load_scrape_status_roundtrip(tmp_path):
    path = tmp_path / "scrape_status.yaml"
    records = {
        "kavoholik": {
            "name": "Kavoholik",
            "status": "ok",
            "last_run": "2026-07-06",
            "consecutive_non_ok": 0,
            "product_count": 1,
            "product_urls": ["https://kavoholik.sk/kava"],
        },
        "broken-roaster": {
            "name": "Broken Roaster",
            "status": "failed",
            "last_run": "2026-07-06",
            "consecutive_non_ok": 3,
            "product_count": 0,
            "product_urls": [],
        },
    }
    storage.save_scrape_status(records, path)

    loaded = storage.load_scrape_status(path)
    assert loaded == records
    # Structural sanity check on the on-disk YAML shape.
    raw = yaml.safe_load(path.read_text())
    assert set(raw["broken-roaster"]) == {
        "name",
        "status",
        "last_run",
        "consecutive_non_ok",
        "product_count",
        "product_urls",
    }


def test_load_scrape_status_missing_file_returns_empty_dict(tmp_path):
    assert storage.load_scrape_status(tmp_path / "does-not-exist.yaml") == {}


def test_load_scrape_status_coerces_yaml_date_back_to_string(tmp_path):
    path = tmp_path / "scrape_status.yaml"
    path.write_text(
        "roaster:\n"
        "  name: Roaster\n"
        "  status: failed\n"
        "  last_run: 2026-07-06\n"
        "  consecutive_non_ok: 1\n"
        "  product_count: 0\n"
        "  product_urls: []\n"
    )
    loaded = storage.load_scrape_status(path)
    assert loaded["roaster"]["last_run"] == "2026-07-06"
    assert isinstance(loaded["roaster"]["last_run"], str)


# --- price history (issue #41) -------------------------------------------------


def _history_products():
    return {
        "roaster-a": [
            {
                "name": "Rwanda",
                "url": "https://a.sk/rwanda/",
                "status": "ok",
                "packaging": [{"weight_g": 250, "price": 12.5}, {"weight_g": 1000, "price": 39.0}],
            },
            {
                "name": "Mystery",
                "url": "https://a.sk/mystery/",
                "status": "incomplete",
                "packaging": [{"weight_g": 250, "price": None}],
            },
            {"url": "https://a.sk/kosik/", "status": "not_a_product"},
        ],
    }


def test_build_price_history_rows_records_every_ok_tier_on_first_run():
    rows = storage.build_price_history_rows(_history_products(), "2026-07-12", {})
    # only the ok entry contributes — incomplete/not_a_product never do
    assert [(r["weight_g"], r["price"]) for r in rows] == [(250, 12.5), (1000, 39.0)]
    assert all(r["date"] == "2026-07-12" and r["roaster"] == "roaster-a" for r in rows)


def test_build_price_history_rows_appends_only_changed_prices():
    last = {
        ("roaster-a", "https://a.sk/rwanda/", 250, "", ""): 12.5,   # unchanged
        ("roaster-a", "https://a.sk/rwanda/", 1000, "", ""): 35.0,  # changed 35 -> 39
    }
    rows = storage.build_price_history_rows(_history_products(), "2026-07-12", last)
    assert [(r["weight_g"], r["price"]) for r in rows] == [(1000, 39.0)]


def test_build_price_history_rows_treats_distinct_variants_as_distinct_keys():
    # Two tiers sharing a weight but with different `variant` labels (e.g.
    # whole bean vs ground) must each get their own history key/row instead
    # of colliding into one.
    products = {
        "roaster-a": [
            {
                "name": "Decaf",
                "url": "https://a.sk/decaf/",
                "status": "ok",
                "packaging": [
                    {"weight_g": 1000, "price": 34.0, "variant": "Whole bean"},
                    {"weight_g": 1000, "price": 48.0, "variant": "Ground"},
                ],
            },
        ],
    }
    last = {("roaster-a", "https://a.sk/decaf/", 1000, "Whole bean", ""): 34.0}
    rows = storage.build_price_history_rows(products, "2026-07-12", last)
    # Only the ground tier is new/changed — the whole-bean tier's price is
    # unchanged and must not be re-recorded just because a same-weight
    # sibling tier exists.
    assert [(r["price"], r["variant"]) for r in rows] == [(48.0, "Ground")]


def test_a_renamed_pack_is_recorded_as_a_correction():
    # "na filter" became the roast type instead of a label (issue #388): no new coffee, no price change.
    url = "https://a.sk/kenya/"
    packs = [{"weight_g": 500, "price": 17.9}, {"weight_g": 2000, "price": 60.0}]
    products = {"roaster-a": [
        {"name": "Kenya", "url": url, "status": "ok", "roast_type": roast, "packaging": packs} for roast in ("filter", "espresso")
    ]}
    last = {("roaster-a", url, 500, label, ""): 17.9 for label in ("na filter", "na esspreso moka")}
    rows = storage.build_price_history_rows(products, "2026-12-28", last)
    assert {(r["weight_g"], r["roast_type"], r["correction"]) for r in rows} == {
        (500, "filter", "1"), (500, "espresso", "1"),
        # A size never recorded before is simply new.
        (2000, "filter", ""), (2000, "espresso", ""),
    }


def test_price_history_round_trip_last_wins(tmp_path):
    path = tmp_path / "price_history.csv"
    storage.append_price_history(
        [
            {"date": "2026-07-05", "roaster": "r", "url": "https://a.sk/x/", "weight_g": 250, "price": 10.0, "name": "X"},
        ],
        path,
    )
    storage.append_price_history(
        [
            {"date": "2026-07-12", "roaster": "r", "url": "https://a.sk/x/", "weight_g": 250, "price": 11.0, "name": "X"},
        ],
        path,
    )
    assert path.read_text().splitlines()[0] == "date,roaster,url,weight_g,price,name,variant,roast_type,correction"  # header once
    last = storage.load_last_known_prices(path)
    assert last == {("r", "https://a.sk/x/", 250, "", ""): 11.0}


def test_price_history_migrated_header_resolves_legacy_rows_to_blank_variant(tmp_path):
    # A file written before this column existed has a 6-name header and
    # 6-field rows; migrating just the header line (the only change this
    # fix makes to the real committed file, no per-row backfill) must still
    # let old rows load correctly, with their missing variant resolving to
    # the same "" key new variant-less tiers use.
    path = tmp_path / "price_history.csv"
    path.write_text(
        "date,roaster,url,weight_g,price,name,variant\n"
        "2026-07-05,r,https://a.sk/x/,250,10.0,X\n"
    )
    assert storage.load_last_known_prices(path) == {("r", "https://a.sk/x/", 250, "", ""): 10.0}


def test_price_history_unmigrated_header_silently_drops_variant_not_crashes(tmp_path):
    # Documents exactly why the header migration (old 6-name header ->
    # 7-name header, done once as a pure text edit to the real committed
    # file) is required rather than optional: appending a 7-field row under
    # the OLD 6-name header doesn't raise — csv.DictReader stuffs the extra
    # value under a `None` key instead — so the row's variant is silently
    # lost (falls back to "", same as a genuinely variant-less tier) rather
    # than the read failing loudly. Locks in this degrade-not-crash
    # behavior so it isn't accidentally "fixed" into a KeyError later.
    path = tmp_path / "price_history.csv"
    path.write_text(
        "date,roaster,url,weight_g,price,name\n"
        "2026-07-05,r,https://a.sk/x/,1000,48.0,X,Ground\n"
    )
    assert storage.load_last_known_prices(path) == {("r", "https://a.sk/x/", 1000, "", ""): 48.0}


def test_append_price_history_no_rows_is_a_no_op(tmp_path):
    path = tmp_path / "price_history.csv"
    storage.append_price_history([], path)
    assert not path.exists()  # a run without changes must not create/touch the file


def test_load_last_known_prices_skips_malformed_rows(tmp_path):
    path = tmp_path / "price_history.csv"
    path.write_text(
        "date,roaster,url,weight_g,price,name,variant\n"
        "2026-07-05,r,https://a.sk/x/,250,10.0,X,\n"
        "2026-07-06,r,https://a.sk/x/,not-a-weight,11.0,X,\n"
    )
    assert storage.load_last_known_prices(path) == {("r", "https://a.sk/x/", 250, "", ""): 10.0}


def _duplicate_tier_products():
    return {
        "roaster-a": [
            {
                "name": "Barahona",
                "url": "https://a.sk/barahona/",
                "status": "ok",
                "roast_type": "filter",
                "packaging": [
                    {"weight_g": 1000, "price": 33.9},
                    {"weight_g": 250, "price": 10.9},
                    {"weight_g": 1000, "price": 43.6},
                    {"weight_g": 250, "price": 10.9},
                ],
            },
        ],
    }


def test_price_history_conflicting_duplicate_tiers_do_not_flip_flop(tmp_path):
    path = tmp_path / "price_history.csv"
    products = _duplicate_tier_products()

    def run_once(day):
        rows = storage.build_price_history_rows(products, day, storage.load_last_known_prices(path))
        storage.append_price_history(rows, path)
        return [(r["weight_g"], r["price"]) for r in rows]

    assert run_once("2026-07-14") == [(1000, 33.9), (250, 10.9)]
    assert run_once("2026-07-15") == []
    # Same tiers in another order is still not a price change.
    products["roaster-a"][0]["packaging"].reverse()
    assert run_once("2026-07-16") == []


def test_price_history_duplicate_tiers_still_record_a_real_change():
    last = {
        ("roaster-a", "https://a.sk/barahona/", 1000, "", ""): 30.0,
        ("roaster-a", "https://a.sk/barahona/", 250, "", ""): 10.9,
    }
    rows = storage.build_price_history_rows(_duplicate_tier_products(), "2026-07-14", last)
    assert [(r["weight_g"], r["price"]) for r in rows] == [(1000, 33.9)]


def test_price_history_keeps_roast_types_of_one_url_apart(tmp_path):
    path = tmp_path / "price_history.csv"
    # Row from before the roast_type column, shared by both roast types.
    path.write_text(
        "date,roaster,url,weight_g,price,name,variant,roast_type\n"
        "2026-07-14,roaster-a,https://a.sk/duo/,250,11.3,Duo\n"
    )
    products = {
        "roaster-a": [
            {
                "name": "Duo",
                "url": "https://a.sk/duo/",
                "status": "ok",
                "roast_type": roast_type,
                "packaging": [{"weight_g": 250, "price": 11.3}],
            }
            for roast_type in ("filter", "espresso")
        ],
    }

    def run_once(day):
        rows = storage.build_price_history_rows(products, day, storage.load_last_known_prices(path))
        storage.append_price_history(rows, path)
        return [(r["roast_type"], r["price"]) for r in rows]

    assert run_once("2026-07-15") == []
    products["roaster-a"][1]["packaging"][0]["price"] = 12.0
    assert run_once("2026-07-16") == [("espresso", 12.0)]
    assert run_once("2026-07-17") == []


def test_price_history_split_url_is_not_a_price_change():
    tier = {"weight_g": 250, "price": 9.0}
    products = {
        "r": [
            {"url": "u", "status": "ok", "name": "K", "roast_type": roast, "packaging": [tier]}
            for roast in ("filter", "espresso")
        ]
    }
    assert storage.build_price_history_rows(products, "2026-12-24", {("r", "u", 250, "", ""): 9.0}) == []


# ── Data integrity: stored origins stay canonical (see also issue #14) ──────
# normalize_origin() gates new extractions through coffee_origins.yaml, but
# entries written before that gating existed kept raw LLM text forever
# (hash-gating never re-extracts an unchanged page) — "Huila", "Svet",
# "Indonézie" and friends each became a bogus origin filter option and a
# mangled landing-page slug (/origins/indon-zie/). Guard the artifact
# itself so a regression from any cause fails CI, not just the normalizer.


def test_products_yaml_origins_are_canonical():
    products = storage.load_products()
    canonical = set(normalize.load_country_aliases().values()) | {"Blend"}
    bad = [
        (slug, entry.get("name"), value)
        for slug, entries in products.items()
        for entry in entries
        for value in [entry.get("origin"), *(entry.get("blend_origins") or [])]
        if value is not None and value not in canonical
    ]
    assert bad == [], f"non-canonical origins stored in products.yaml: {bad}"
