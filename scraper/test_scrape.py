import asyncio
import json
import re
from types import SimpleNamespace

import jsonschema
import pytest
import yaml
from bs4 import BeautifulSoup

import normalize
import scrape

# Captured before anything ever monkeypatches it. `scrape.asyncio` is the
# very same module object as this `asyncio` import (module identity, not a
# separate copy) — the autouse `_no_real_politeness_sleep` fixture below
# patches `scrape.asyncio.sleep` globally, so any later `asyncio.sleep`
# lookup (including from this test file itself) would otherwise also see
# the stub, not the real function, making it impossible to restore real
# sleep()-based yielding within a single test.
_REAL_ASYNCIO_SLEEP = asyncio.sleep


def _soup(html):
    """Build a BeautifulSoup the same way process_roaster does (issue #27:
    the extraction helpers now take an already-parsed soup instead of a raw
    HTML string, since a product page used to be re-parsed from scratch by
    each one of them)."""
    return BeautifulSoup(html or "", normalize.HTML_PARSER)


def fake_result(
    success=True,
    html="",
    markdown=None,
    links=None,
    url="https://x.sk/",
    redirected_url=None,
):
    return SimpleNamespace(
        success=success,
        html=html,
        markdown=markdown,
        links=links or {"internal": []},
        url=url,
        redirected_url=redirected_url,
    )


def coffee_page(name="Rwanda Kigali", price="9.00", facts="Praženie: espresso"):
    """A product page the extraction rules read in full."""
    return fake_result(
        html=f'<html><head><title>{name}</title><meta property="product:price:amount" content="{price}"></head>'
        f"<body><h1>{name}</h1><p>{facts}</p><p>Balenie: 250 g</p><p>{'x' * 200}</p></body></html>"
    )


class FakeCrawler:
    """Duck-typed stand-in for crawl4ai's AsyncWebCrawler: `.arun(url, config)`."""

    def __init__(self, responses):
        self.responses = responses  # dict url -> fake_result(...)
        self.calls = []

    async def arun(self, url, config=None):
        self.calls.append(url)
        result = self.responses.get(url)
        if result is None:
            return fake_result(success=False)
        return result


@pytest.fixture(autouse=True)
def _no_real_politeness_sleep(monkeypatch):
    """process_roaster/run() now insert a real POLITENESS_DELAY_SECONDS
    sleep (issue #27) between same-domain fetches, and most tests exercise
    a roaster with several discovered pages/products — without this, the
    suite would burn several real seconds per such test. Stub
    asyncio.sleep to return instantly by default; the dedicated
    politeness-delay tests below install their own instrumented stub (via
    the same `monkeypatch` fixture instance, which simply overrides this)
    to actually verify the call happens with the right arguments.
    """

    async def instant_sleep(seconds):
        return None

    monkeypatch.setattr(scrape.asyncio, "sleep", instant_sleep)
    monkeypatch.setattr(scrape, "SECOND_TRY_DELAY_SECONDS", 0)  # some tests put the real sleep back


# --- load_products (YAML date round-trip) ------------------------------------


def test_load_products_coerces_yaml_date_back_to_string(tmp_path):
    # An unquoted "2026-07-04" scalar is parsed by PyYAML as a datetime.date,
    # not the str this pipeline stores it as — load_products must undo that.
    path = tmp_path / "products.yaml"
    path.write_text("roaster:\n- url: https://x.sk/a\n  last_seen: 2026-07-04\n")
    data = scrape.load_products(path)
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
    roasters = scrape.load_roasters(path)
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
        scrape.load_roasters(path)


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
        scrape.load_roasters(path)


def test_normalize_price_comma_decimal():
    assert normalize.normalize_price("12,90 €") == 12.90


def test_normalize_price_thousands_and_decimal():
    assert normalize.normalize_price("1.234,56 €") == 1234.56


# --- normalize_price edge cases ---------------------------------------------


def test_normalize_price_from_prefix():
    # "od" = "from" — take the number that follows.
    assert normalize.normalize_price("od 12,90 €") == 12.90


def test_normalize_price_range_takes_first():
    assert normalize.normalize_price("12,90 - 15,90 €") == 12.90


def test_normalize_price_space_thousands_separator():
    assert normalize.normalize_price("1 234,56 €") == 1234.56


def test_normalize_price_english_thousands_and_decimal():
    # "1,234.56" — comma is the thousands separator here (dot is last => decimal).
    assert normalize.normalize_price("1,234.56 €") == 1234.56


def test_normalize_price_nbsp_and_whitespace():
    assert normalize.normalize_price("  12,90 € ") == 12.90


def test_normalize_price_per_kg_suffix_does_not_crash():
    assert normalize.normalize_price("24,90 € / kg") == 24.90


def test_normalize_price_no_number_returns_none():
    assert normalize.normalize_price("Vypredané") is None
    assert normalize.normalize_price("") is None
    assert normalize.normalize_price(None) is None


# --- parse_weight ------------------------------------------------------------


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Etiópia Yirgacheffe 250 g", 250),
        ("Brazil Cerrado 200g", 200),
        ("House Blend 1 kg", 1000),
        ("Sample pack 0,25 kg", 250),
        ("Big bag 1000 g", 1000),
        ("Espresso 1,5kg", 1500),
        ("Kenya AA", None),
        ("", None),
        (None, None),
    ],
)
def test_parse_weight(text, expected):
    assert normalize.parse_weight(text) == expected


# --- extract_woocommerce_variations -------------------------------------------


WOO_VARIATIONS_HTML = (
    '<form class="variations_form cart" data-product_variations="'
    "[{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;1000-g&quot;},"
    "&quot;display_price&quot;:34,&quot;display_regular_price&quot;:34},"
    "{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;},"
    "&quot;display_price&quot;:11,&quot;display_regular_price&quot;:11}]"
    '"></form>'
)


def test_extract_woocommerce_variations_parses_weight_price_pairs():
    tiers = normalize.extract_woocommerce_variations(_soup(WOO_VARIATIONS_HTML))
    assert tiers == [
        {"weight_g": 1000, "price": 34.0},
        {"weight_g": 250, "price": 11.0},
    ]


def test_extract_woocommerce_variations_recognizes_vaha_weight_slug():
    # casa-del-caffe.sk uses "attribute_pa_vaha-balenia" ("package weight")
    # instead of Trip Coffee Roasters' "attribute_pa_hmotnost" — both mean
    # "weight" in Slovak, sites pick either taxonomy name.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_vaha-balenia&quot;:&quot;500g&quot;},"
        "&quot;display_price&quot;:16.9},"
        "{&quot;attributes&quot;:{&quot;attribute_pa_vaha-balenia&quot;:&quot;1000g&quot;},"
        "&quot;display_price&quot;:29.9}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == [
        {"weight_g": 500, "price": 16.9},
        {"weight_g": 1000, "price": 29.9},
    ]


def test_extract_woocommerce_variations_recognizes_weight_slug():
    # sweetbeans.coffee uses the untranslated English WooCommerce slug
    # "attribute_pa_weight", and disambiguation suffixes like "-2" on a
    # value ("500-gr-2") must not break weight parsing.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_weight&quot;:&quot;200-gr&quot;},"
        "&quot;display_price&quot;:14},"
        "{&quot;attributes&quot;:{&quot;attribute_pa_weight&quot;:&quot;500-gr-2&quot;},"
        "&quot;display_price&quot;:29}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == [
        {"weight_g": 200, "price": 14.0},
        {"weight_g": 500, "price": 29.0},
    ]


def test_extract_woocommerce_variations_recognizes_balenie_weight_slug():
    # simplecoffee.sk uses "attribute_pa_balenie" ("packaging").
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_balenie&quot;:&quot;250g&quot;},"
        "&quot;display_price&quot;:9.9},"
        "{&quot;attributes&quot;:{&quot;attribute_pa_balenie&quot;:&quot;1000g&quot;},"
        "&quot;display_price&quot;:35.9}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == [
        {"weight_g": 250, "price": 9.9},
        {"weight_g": 1000, "price": 35.9},
    ]


@pytest.mark.parametrize(
    "attribute, slug",
    [("attribute_pa_velkost", "250-g"), ("attribute_balicek", "250g"), ("attribute_pa_gramaz", "250")],
)
def test_extract_woocommerce_variations_reads_other_slovak_size_attributes(attribute, slug):
    variations = [{"attributes": {attribute: slug}, "display_price": 11.500001}]
    html = f"<form data-product_variations='{json.dumps(variations)}'></form>"
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == [{"weight_g": 250, "price": 11.5}]


def test_extract_woocommerce_variations_ignores_clothing_sizes():
    variations = [{"attributes": {"attribute_velkost": "XL"}, "display_price": 29}]
    html = f"<form data-product_variations='{json.dumps(variations)}'></form>"
    assert normalize.extract_woocommerce_variations(_soup(html)) == []


def test_extract_woocommerce_variations_absent_returns_empty():
    tiers = normalize.extract_woocommerce_variations(_soup("<html><body>no form here</body></html>"))
    assert tiers == []


def test_extract_woocommerce_variations_malformed_json_returns_raw_and_empty_tiers():
    html = '<form data-product_variations="not valid json"></form>'
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == []


def test_extract_woocommerce_variations_keeps_distinct_tiers_for_a_second_variant_axis():
    # Same weight, but a second attribute (grind) genuinely distinguishes
    # the two variations — both tiers must survive, each tagged with its
    # own variant label, instead of collapsing into one.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;,"
        "&quot;attribute_pa_typ&quot;:&quot;zrnkova&quot;},"
        "&quot;display_price&quot;:11,&quot;display_regular_price&quot;:11},"
        "{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;,"
        "&quot;attribute_pa_typ&quot;:&quot;mleta&quot;},"
        "&quot;display_price&quot;:13,&quot;display_regular_price&quot;:13}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == [
        {"weight_g": 250, "price": 11.0, "variant": "zrnkova"},
        {"weight_g": 250, "price": 13.0, "variant": "mleta"},
    ]


def test_extract_woocommerce_variations_dedupes_true_duplicate_first_wins():
    # Same weight, no second axis at all — a genuine duplicate variation
    # (e.g. a site glitch) still collapses to the first-seen price.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;},"
        "&quot;display_price&quot;:11,&quot;display_regular_price&quot;:11},"
        "{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;},"
        "&quot;display_price&quot;:13,&quot;display_regular_price&quot;:13}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == [{"weight_g": 250, "price": 11.0}]


def test_extract_woocommerce_variations_skips_unparseable_weight():
    # No "hmotnost" (weight) attribute key on this variation at all.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_sposob-prazenia&quot;:&quot;espresso&quot;},"
        "&quot;display_price&quot;:11}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == []


def test_extract_woocommerce_variations_skips_zero_and_missing_price():
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;},"
        "&quot;display_price&quot;:0},"
        "{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;1000-g&quot;}}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == []


def test_extract_woocommerce_variations_non_list_json_returns_raw_and_empty_tiers():
    # Well-formed JSON that isn't a list (e.g. a bare number) must degrade
    # gracefully rather than raising when iterated.
    html = '<form data-product_variations="5"></form>'
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == []


def test_extract_woocommerce_variations_skips_non_dict_attributes():
    # A variation whose "attributes" value isn't an object must be skipped,
    # not raise, when .items() would otherwise be called on it.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:&quot;x&quot;,&quot;display_price&quot;:11}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == []


def test_extract_woocommerce_variations_skips_non_string_weight_slug():
    # A weight attribute value that isn't a string (e.g. a bare number) must
    # be skipped, not raise, when .replace() would otherwise be called on it.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:1000},"
        "&quot;display_price&quot;:34}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == []


def test_extract_woocommerce_variations_skips_boolean_price():
    # bool is an int subclass in Python — "display_price": true must not be
    # silently coerced into price 1.0.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;},"
        "&quot;display_price&quot;:true}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert tiers == []


def test_woocommerce_extraction_helpers_accept_a_pre_parsed_soup():
    # issue #27: all four extraction helpers take an already-built
    # BeautifulSoup, not a raw HTML string, so process_roaster can parse a
    # product page once and reuse the soup across all of them. Passing a
    # BeautifulSoup object in directly (no HTML string in sight) is the
    # contract this locks in.
    soup = BeautifulSoup(WOO_VARIATIONS_HTML, normalize.HTML_PARSER)
    assert isinstance(normalize.extract_woocommerce_variations(soup), list)
    assert normalize.extract_woocommerce_origin(soup) is None or isinstance(normalize.extract_woocommerce_origin(soup), str)
    assert normalize.extract_woocommerce_roast_type(soup) in (None, "filter", "espresso")
    assert normalize.extract_woocommerce_weight(soup) is None or isinstance(normalize.extract_woocommerce_weight(soup), int)


# --- extract_shoptet_variations ----------------------------------------------


def _shoptet_html(records, product_id="1290"):
    """Build a minimal Shoptet product page: trackingScript data-products
    JSON + the add-to-cart form's hidden productId input."""
    payload = json.dumps({"products": records}, ensure_ascii=False).replace("'", "&#39;")
    return (
        f"<script id=\"trackingScript\" data-products='{payload}'></script>"
        f'<input type="hidden" name="productId" value="{product_id}" />'
    )


# The real shape from praziarenvelkezaluzie.sk (issue: LLM fabricated 15
# weight tiers for a 2-weight product): weight axis × grind axis, every
# grind of a weight at the same price, plus a related-products-carousel
# record under a different base_id.
SHOPTET_RECORDS = {
    "2406": {
        "base_id": 1290,
        "variant": "Hmotnosť: 500g, Zomlieť kávu?: Zrnková káva",
        "value": "17",
    },
    "2412": {
        "base_id": 1290,
        "variant": "Hmotnosť: 500g, Zomlieť kávu?: Mletá káva na zalievanie",
        "value": "17",
    },
    "2409": {
        "base_id": 1290,
        "variant": "Hmotnosť: 1000g, Zomlieť kávu?: Zrnková káva",
        "value": "34",
    },
    "2415": {
        "base_id": 1290,
        "variant": "Hmotnosť: 1000g, Zomlieť kávu?: Mletá káva na frenchpress",
        "value": "34",
    },
    "2316": {
        "base_id": 1284,
        "variant": "Hmotnosť: 500g, Zomlieť kávu?: Zrnková káva",
        "value": "15",
    },
}


def test_extract_shoptet_variations_keeps_distinct_grind_tiers_per_weight():
    tiers = normalize.extract_shoptet_variations(_soup(_shoptet_html(SHOPTET_RECORDS)))
    assert sorted(tiers, key=lambda t: (t["weight_g"], t["variant"])) == [
        {"weight_g": 500, "price": 17.0, "variant": "Zomlieť kávu?: Mletá káva na zalievanie"},
        {"weight_g": 500, "price": 17.0, "variant": "Zomlieť kávu?: Zrnková káva"},
        {"weight_g": 1000, "price": 34.0, "variant": "Zomlieť kávu?: Mletá káva na frenchpress"},
        {"weight_g": 1000, "price": 34.0, "variant": "Zomlieť kávu?: Zrnková káva"},
    ]


def test_extract_shoptet_variations_excludes_related_product_records():
    # The base_id 1284 record (€15) belongs to the related-products carousel,
    # not this page's product.
    tiers = normalize.extract_shoptet_variations(_soup(_shoptet_html(SHOPTET_RECORDS)))
    assert all(t["price"] != 15.0 for t in tiers)


def test_extract_shoptet_variations_absent_returns_empty():
    tiers = normalize.extract_shoptet_variations(_soup("<html><body>plain page</body></html>"))
    assert tiers == []


def test_extract_shoptet_variations_missing_product_id_returns_empty():
    # Without the hidden productId input there's no way to tell this page's
    # own variant records from the related-products carousel — bail rather
    # than risk folding a related product's price into the tiers.
    payload = json.dumps({"products": SHOPTET_RECORDS})
    html = f"<script id=\"trackingScript\" data-products='{payload}'></script>"
    tiers = normalize.extract_shoptet_variations(_soup(html))
    assert tiers == []


def test_extract_shoptet_variations_malformed_json_returns_empty():
    html = (
        "<script id=\"trackingScript\" data-products='not json {'></script>"
        '<input type="hidden" name="productId" value="1290" />'
    )
    tiers = normalize.extract_shoptet_variations(_soup(html))
    assert tiers == []


def test_extract_shoptet_variations_skips_unparseable_weight_and_bad_price():
    records = {
        "1": {"base_id": 7, "variant": "Zomlieť kávu?: Zrnková káva", "value": "17"},
        "2": {"base_id": 7, "variant": "Hmotnosť: 500g", "value": "zero"},
        "3": {"base_id": 7, "variant": "Hmotnosť: 500g", "value": None},
        "4": {"base_id": 7, "variant": "Hmotnosť: 250g", "value": "9.5"},
    }
    tiers = normalize.extract_shoptet_variations(_soup(_shoptet_html(records, product_id="7")))
    assert tiers == [{"weight_g": 250, "price": 9.5}]


# --- is_coffee (non-coffee filtering) ---------------------------------------


@pytest.mark.parametrize(
    "name",
    [
        "Etiópia Yirgacheffe",
        "Colombia Huila Washed 250 g",
        "House Espresso Blend",
        "Kenya AA",
        "Kapsule Guatemala",  # capsules ARE coffee — must be kept
        "Ethiopia Cupping Score 87",  # "cupping" must not collide with "cup"
    ],
)
def test_is_coffee_keeps_real_coffees(name):
    assert normalize.is_coffee(name) is True


@pytest.mark.parametrize(
    "name",
    [
        "Darčeková poukážka 50 €",
        "Mesačné predplatné kávy",
        "Coffee subscription box",
        "Wilfa Uniform mlynček na kávu",
        "Hario V60 dripper",
        "Fellow Stagg kettle",
        "Aeropress Go",
        "Espresso tamper 58mm",
        "Gift card",
        "Brandované tričko",
        "Degustačný balíček, Spoznaj krajinu kávy",
        "Darčekový balíček pre kávičkárov",
        "Espresso cup 60ml – Grey",
        "ECM Classica PID II",
        "Bezzera Unica PID",
        "Rocket Appartamento TCA BLACK/COPER",
        "Eureka Mignon Silenzio 55, 16CR Chrome",
        "Timemore Chestnut C3S Max",
        "Prskaná kolekcia (s uškom)",
        "Modrá & Ružová kolekcia (bez uška)",
        "Štipec na kávový balík",
        "Baristický kurz BASIC",
        "Turn-N-Seal vakuová dóza 600 ml",
        "Hario nádoba nahrádna V60-02 600 ml",
        "Kávoláda GENTLEMAN 50g",
        "Červené víno s kávou 0,75l",
        "Alternatívny kávovar Hario V60 - set",
        "Vianočný punč cascara",
        "Čajová súprava",
        "Čajník Hario",
    ],
)
def test_is_coffee_drops_non_coffee(name):
    assert normalize.is_coffee(name) is False


# --- looks_like_product_link -------------------------------------------------


@pytest.mark.parametrize(
    "href",
    [
        "https://x.sk/ro",
        "https://x.sk/it/",
        "https://x.sk/kosik/",
        "https://x.sk/prihlasenie/",
        "https://x.sk/kontakt/",
        "https://x.sk/vop/",
        "https://x.sk/b2b/",
        "https://x.sk/sluzby/",
        "https://x.sk/news/colombia-el-rubi",
        # issue #37: category / brand / account / legal listings that used to
        # slip through and get cached as not_a_product (1,042 entries strong)
        "https://x.sk/kategoria/zrnkova-kava/",
        "https://x.sk/kategoria-produktu/espresso/",
        "https://x.sk/znacka/la-marzocco/",
        "https://x.sk/moj-ucet/",
        "https://x.sk/odstupenie-od-zmluvy/",
        "https://x.sk/clanky/ako-pripravit-v60/",
        "https://x.sk/collections/filter-coffee",  # Shopify collection listing
        "https://x.sk/velkoobchod/",
        "https://x.sk/prislusenstvo/salky/",
        "https://x.sk/",  # bare site root, never a product page
        "https://x.sk",
        "https://x.sk/sk",  # language home page
        "https://x.sk/en/",
    ],
)
def test_looks_like_product_link_rejects_site_plumbing(href):
    assert scrape.looks_like_product_link(href) is False


@pytest.mark.parametrize(
    "href",
    [
        "https://x.sk/rwanda/",
        "https://x.sk/produkty/kolumbia-huila/",
        # issue #37: exact-segment matching must not reject product slugs
        # that merely CONTAIN a blocked word as a substring
        "https://x.sk/produkt/kava-info-brazil/",
        "https://x.sk/produkt/vychutnajte-si-etiopiu/",  # contains "chut"
        # Shopify nests real product pages under a collection
        "https://x.sk/collections/filter/products/ethiopia-sidamo",
    ],
)
def test_looks_like_product_link_accepts_plausible_products(href):
    assert scrape.looks_like_product_link(href) is True


# --- find_next_page_url (offline) -------------------------------------------


def test_find_next_page_url_rel_next_link():
    html = '<html><head><link rel="next" href="/shop?page=2"></head><body></body></html>'
    assert scrape.find_next_page_url(html, "https://x.sk/shop") == "https://x.sk/shop?page=2"


def test_find_next_page_url_anchor_class():
    html = '<a class="pagination__next" href="/shop/page/2">Next</a>'
    assert scrape.find_next_page_url(html, "https://x.sk/shop") == "https://x.sk/shop/page/2"


def test_find_next_page_url_slovak_text():
    html = '<div class="pager"><a href="?page=3">Ďalšia</a></div>'
    assert (
        scrape.find_next_page_url(html, "https://x.sk/shop?page=2")
        == "https://x.sk/shop?page=3"
    )


def test_find_next_page_url_none_when_absent():
    html = "<html><body><div class='product'>Coffee</div></body></html>"
    assert scrape.find_next_page_url(html, "https://x.sk/shop") is None


def test_find_next_page_url_ignores_self_reference():
    # A "next" link pointing back at the current URL must not create a loop.
    html = '<a rel="next" href="https://x.sk/shop">Next</a>'
    assert scrape.find_next_page_url(html, "https://x.sk/shop") is None


# --- normalize_roast_type ----------------------------------------------------


def test_normalize_roast_type_from_free_text():
    assert normalize.normalize_roast_type("Espresso") == "espresso"


def test_normalize_roast_type_filter_slovak_text():
    assert normalize.normalize_roast_type("Prekvapkávaná") == "filter"


def test_normalize_roast_type_pour_over_slovak_text():
    # "Zalievaná" (pour-over) and "kvapkovú" (drip) — common values in a
    # WooCommerce "recommended preparation method" attribute list.
    assert normalize.normalize_roast_type("Zalievaná") == "filter"
    assert normalize.normalize_roast_type("kvapkovú kávu") == "filter"


def test_normalize_roast_type_espresso_wins_in_multi_method_list():
    # "Espresso, Moka, Zalievaná" — a real WooCommerce recommended-method
    # list — must resolve to espresso, not filter.
    assert normalize.normalize_roast_type("Espresso, Moka, Zalievaná") == "espresso"


def test_normalize_roast_type_nespresso_not_swallowed_by_espresso():
    # "nespresso" contains "espresso" as a substring — the capsule check must
    # run before the espresso one or every capsule misclassifies as espresso.
    assert normalize.normalize_roast_type("Nespresso") == "nespresso"
    assert normalize.normalize_roast_type(None, None, "Ethiopia — Nespresso kompatibilné kapsule") == "nespresso"


def test_normalize_roast_type_capsule_keywords():
    assert normalize.normalize_roast_type("Kávové kapsule") == "nespresso"
    assert normalize.normalize_roast_type(None, None, "Brazil coffee capsules 10 ks") == "nespresso"


def test_normalize_roast_type_drip_bag():
    assert normalize.normalize_roast_type("Drip bag") == "drip-bag"
    assert normalize.normalize_roast_type(None, None, "Kolumbia dripbag 12 g") == "drip-bag"


def test_normalize_roast_type_dripper_equipment_is_not_drip_bag():
    # Bare "drip" must not match — "Hario V60 dripper" is brewing equipment.
    assert normalize.normalize_roast_type(None, None, "Hario V60 dripper") is None


def test_normalize_roast_type_category_hint_is_last_resort():
    # Only used when the page itself states nothing at all.
    assert normalize.normalize_roast_type(None, None, "Some Coffee", category_hint="filter") == "filter"
    assert normalize.normalize_roast_type(None, None, "Some Coffee", category_hint="nespresso") == "nespresso"
    assert normalize.normalize_roast_type(None, None, "Some Coffee", category_hint="drip-bag") == "drip-bag"


def test_normalize_roast_type_page_text_wins_over_category_hint():
    # A category hint must not override what the page actually states.
    assert normalize.normalize_roast_type("Espresso", None, None, category_hint="filter") == "espresso"


# --- extract_woocommerce_roast_type --------------------------------------------


def test_extract_woocommerce_roast_type_espresso_wins_in_multi_method_list():
    html = (
        '<tr class="woocommerce-product-attributes-item--attribute_pa_odporucany-sposob-pripravy">'
        '<td><span class="wd-term-name">Espresso</span><span class="wd-term-sep">, </span>'
        '<span class="wd-term-name">Zalievaná</span></td></tr>'
    )
    assert normalize.extract_woocommerce_roast_type(_soup(html)) == "espresso"


def test_extract_woocommerce_roast_type_filter_only():
    html = (
        '<tr class="woocommerce-product-attributes-item--attribute_pa_odporucany-sposob-pripravy">'
        '<td><span class="wd-term-name">Zalievaná</span></td></tr>'
    )
    assert normalize.extract_woocommerce_roast_type(_soup(html)) == "filter"


def test_extract_woocommerce_roast_type_ignores_unrelated_roast_degree_attribute():
    # "Stupeň praženia" (roast degree: light/medium/dark) is a DIFFERENT
    # attribute and must not be mistaken for the prep-method one.
    html = (
        '<tr class="woocommerce-product-attributes-item--attribute_pa_stupen-prazenia">'
        '<td><span class="wd-term-name">Tmavé</span></td></tr>'
    )
    assert normalize.extract_woocommerce_roast_type(_soup(html)) is None


def test_extract_woocommerce_roast_type_absent_returns_none():
    assert normalize.extract_woocommerce_roast_type(_soup("<html><body>nothing here</body></html>")) is None


# --- extract_woocommerce_weight -------------------------------------------------


def test_extract_woocommerce_weight_parses_core_field():
    html = (
        '<tr class="woocommerce-product-attributes-item woocommerce-product-attributes-item--weight">'
        "<td>0,06 kg</td></tr>"
    )
    assert normalize.extract_woocommerce_weight(_soup(html)) == 60


def test_extract_woocommerce_weight_ignores_custom_attribute_rows():
    # A custom attribute_pa_* row must not be mistaken for the core field.
    html = (
        '<tr class="woocommerce-product-attributes-item--attribute_pa_hmotnost">'
        "<td>250 g</td></tr>"
    )
    assert normalize.extract_woocommerce_weight(_soup(html)) is None


def test_extract_woocommerce_weight_absent_returns_none():
    assert normalize.extract_woocommerce_weight(_soup("<html><body>nothing here</body></html>")) is None


def test_normalize_roast_type_none_when_unstated():
    assert normalize.normalize_roast_type(None) is None
    assert normalize.normalize_roast_type("") is None


# --- normalize_roast_type fallback chain --------------------------------------


def test_normalize_roast_type_falls_back_to_process_text():
    assert normalize.normalize_roast_type(None, "filter roast", "Some Blend") == "filter"


def test_normalize_roast_type_falls_back_to_name():
    assert normalize.normalize_roast_type(None, None, "Espresso Blend") == "espresso"


def test_normalize_roast_type_raw_wins_over_process_and_name():
    assert normalize.normalize_roast_type("Espresso", "filter roast", "Filter Blend") == "espresso"


# --- normalize_origin ---------------------------------------------------------


def test_normalize_origin_translates_slovak_text():
    assert normalize.normalize_origin("Etiópia", "some name") == "Ethiopia"


def test_normalize_origin_falls_back_to_name_when_raw_missing():
    assert normalize.normalize_origin(None, "brazil • doce citrus") == "Brazil"


def test_normalize_origin_trusts_raw_over_name_when_both_present():
    # LLM origin wins as-is — no cross-check against a differing name mention.
    assert normalize.normalize_origin("Colombia", "brazil • doce citrus") == "Colombia"


# --- normalize_origin diacritic-insensitive matching --------------------------


def test_strip_diacritics_folds_accents_to_ascii():
    assert normalize.strip_diacritics("Salvádor") == "Salvador"
    assert normalize.strip_diacritics("Brazília") == "Brazilia"


def test_normalize_origin_matches_alias_despite_stray_accent_in_name():
    # "Salvádor" (stray accent) must still match the "salvador" alias.
    assert normalize.normalize_origin(None, "Salvádor El Borbollon") == "El Salvador"


def test_normalize_origin_matches_brasil_spelling():
    assert normalize.normalize_origin(None, "Brasil Santos Mogiana") == "Brazil"


def test_normalize_origin_matches_costarica_no_space():
    assert normalize.normalize_origin(None, "Costarica Palmichal Los Vindas") == "Costa Rica"


def test_normalize_origin_discards_unmatched_raw_text_instead_of_keeping_it_verbatim():
    # issue #14: raw LLM free text that matches no known country/blend signal
    # must not leak into the origin field verbatim — it would pollute the
    # site's origin filter dropdown with one-off values. Note this does NOT
    # fall back to scanning `name` — raw, once present, is still never
    # cross-checked against name (same invariant as before).
    assert normalize.normalize_origin("Fantasyland", None) is None
    assert normalize.normalize_origin("Fantasyland", "Ethiopia Sidamo") is None


def test_normalize_origin_unmatched_raw_still_falls_back_to_blend_keyword_in_raw():
    assert normalize.normalize_origin("Zmes rôznych krajín", None) == "Blend"


def test_normalize_origin_none_when_nothing_matches():
    assert normalize.normalize_origin(None, "Mystery Coffee") is None
    assert normalize.normalize_origin("Mystery Coffee", None) is None


def test_normalize_origin_none_for_whitespace_only_raw():
    # A blank-but-truthy raw origin must not survive as "" (schema requires minLength 1).
    assert normalize.normalize_origin("   ", "some name") is None


@pytest.mark.parametrize(
    "raw, expected",
    [
        # Unambiguous single-country regions heal to their country (issue #106)
        # rather than being stored raw as "Huila"/"Tolima"/"Blue Mountain".
        ("Huila", "Colombia"),
        ("Tolima", "Colombia"),
        ("Blue Mountain", "Jamaica"),
        # Czech spelling of a country name.
        ("Indonézie", "Indonesia"),
    ],
)
def test_normalize_origin_heals_region_and_foreign_country_aliases(raw, expected):
    assert normalize.normalize_origin(raw, None) == expected


def test_normalize_origin_svet_world_is_not_a_country():
    # "Svet" (Slovak/Czech for "world") pins no source country — stays null
    # rather than leaking into the origin dropdown (issue #106).
    assert normalize.normalize_origin("Svet", None) is None


# --- normalize_origin blend fallback ------------------------------------------


@pytest.mark.parametrize(
    "name",
    ["House Blend", "Espresso zmes", "Ranná zmesi", "Morning Mix"],
)
def test_normalize_origin_blend_name_falls_back_to_blend(name):
    # A multi-origin blend rarely states one source country — "Blend" is the
    # honest origin here, not a gap to keep chasing.
    assert normalize.normalize_origin(None, name) == "Blend"


def test_normalize_origin_single_country_name_beats_claimed_blend():
    assert normalize.normalize_origin("Blend", "RWANDA - Kigali") == "Rwanda"
    assert normalize.normalize_origin("Blend", "Rwanda House Blend") == "Blend"


def test_normalize_origin_country_alias_wins_over_blend_keyword():
    assert normalize.normalize_origin(None, "Brazil Espresso Blend") == "Brazil"


@pytest.mark.parametrize(
    "name",
    ["Balíček VARIETY 3 x 200g", "Balíček DOBRODRUH 3x200g"],
)
def test_normalize_origin_variety_bundle_falls_back_to_blend(name):
    assert normalize.normalize_origin(None, name) == "Blend"


def test_normalize_origin_balicek_alone_without_multiplier_does_not_trigger_blend():
    # "balíček" alone is too generic (any packaged coffee) - only a
    # "balíček" + "N x" combination signals a multi-coffee variety pack.
    assert normalize.normalize_origin(None, "Espresso balíček 250g") is None


# --- extract_woocommerce_origin ------------------------------------------------


WOO_ORIGIN_ROW_HTML = (
    '<tr class="woocommerce-product-attributes-item woocommerce-product-attributes-item--attribute_pa_krajina-povodu">'
    '<th><span class="wd-attr-name">Krajina pôvodu</span></th>'
    '<td><span class="wd-term-name">Brazília</span><span class="wd-term-sep">, </span>'
    '<span class="wd-term-name">Honduras</span></td></tr>'
)


def test_extract_woocommerce_origin_multi_country_is_blend():
    assert normalize.extract_woocommerce_origin(_soup(WOO_ORIGIN_ROW_HTML)) == "Blend"


def test_extract_woocommerce_origin_single_country():
    html = (
        '<tr class="woocommerce-product-attributes-item--attribute_pa_krajina-povodu">'
        '<td><span class="wd-term-name">Etiópia</span></td></tr>'
    )
    assert normalize.extract_woocommerce_origin(_soup(html)) == "Ethiopia"


def test_extract_woocommerce_origin_absent_returns_none():
    assert normalize.extract_woocommerce_origin(_soup("<html><body>no attribute table</body></html>")) is None


def test_extract_woocommerce_origin_unrecognized_text_returns_none():
    html = (
        '<tr class="woocommerce-product-attributes-item--attribute_pa_krajina-povodu">'
        '<td><span class="wd-term-name">Neznáma planéta</span></td></tr>'
    )
    assert normalize.extract_woocommerce_origin(_soup(html)) is None


# --- normalize_product --------------------------------------------------------


def test_normalize_product_multi_weight_packaging():
    raw = {
        "name": "RWANDA - Kigali",
        "origin": "Rwanda",
        "process": "washed",
        "roast_type": "Filter",
        "packaging": [
            {"weight": "1000 g", "price": "44 €"},
            {"weight": "250 g", "price": "12,50 €"},
        ],
    }
    result = normalize.normalize_product(raw, "https://x.sk/rwanda/", "2026-07-04")
    assert result["name"] == "RWANDA - Kigali"
    assert result["roast_type"] == "filter"
    assert result["status"] == "ok"
    assert result["last_seen"] == "2026-07-04"
    assert result["packaging"] == [
        {"weight_g": 1000, "price": 44.0},
        {"weight_g": 250, "price": 12.5},
    ]


def test_normalize_product_drops_tiers_with_no_price():
    raw = {
        "name": "Kenya AA",
        "packaging": [{"weight": "250 g", "price": "Vypredané"}, {"weight": "1 kg", "price": "30 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/kenya/", "2026-07-04")
    assert result["packaging"] == [{"weight_g": 1000, "price": 30.0}]


def test_normalize_product_none_when_no_valid_packaging():
    raw = {"name": "Kenya AA", "packaging": [{"weight": "250 g", "price": "Vypredané"}]}
    assert normalize.normalize_product(raw, "https://x.sk/kenya/", "2026-07-04") is None


def test_normalize_product_none_for_non_coffee_name():
    raw = {"name": "Darčeková poukážka", "packaging": [{"price": "20 €"}]}
    assert normalize.normalize_product(raw, "https://x.sk/gift/", "2026-07-04") is None


def test_normalize_product_none_when_claude_declined():
    assert normalize.normalize_product(None, "https://x.sk/kava/", "2026-07-04") is None


def test_normalize_product_uses_variation_tiers_when_provided():
    # LLM-guessed packaging is deliberately wrong here — variation_tiers,
    # sourced from WooCommerce's own JSON, must win.
    raw = {
        "name": "Mexico Santa Cruz",
        "origin": "Mexico",
        "process": "Washed",
        "roast_type": "Espresso",
        "packaging": [{"weight": "1 g", "price": "99,00 €"}],
    }
    tiers = [{"weight_g": 1000, "price": 34.0}, {"weight_g": 250, "price": 11.0}]
    result = normalize.normalize_product(raw, "https://x.sk/mexico/", "2026-07-08", hints=normalize.Hints(variation_tiers=tiers))
    assert result["status"] == "ok"
    assert result["packaging"] == tiers


def test_normalize_product_uses_roast_type_hint_when_page_states_nothing():
    # Site (e.g. a Shopify collection) never states roast_type on the
    # product page itself — the discovery-category hint fills it in.
    raw = {
        "name": "Some Coffee",
        "origin": "Brazil",
        "packaging": [{"weight": "250 g", "price": "12,00 €"}],
    }
    result = normalize.normalize_product(
        raw, "https://x.sk/some-coffee/", "2026-07-08", hints=normalize.Hints(category_roast_type="espresso")
    )
    assert result["status"] == "ok"
    assert result["roast_type"] == "espresso"


def test_normalize_product_roast_type_attribute_hint_wins_over_llm_guess():
    # LLM left roast_type null — the deterministic WooCommerce attribute-row
    # hint fills it in, overriding whatever the LLM would otherwise guess.
    raw = {
        "name": "Kolumbia Excelso",
        "origin": "Colombia",
        "packaging": [{"weight": "250 g", "price": "10,00 €"}],
    }
    result = normalize.normalize_product(
        raw, "https://x.sk/kolumbia/", "2026-07-08", hints=normalize.Hints(roast_type="filter")
    )
    assert result["status"] == "ok"
    assert result["roast_type"] == "filter"


def test_normalize_product_variation_tiers_still_requires_a_name():
    # variation_tiers alone doesn't make a page a product — the model declining
    # (raw=None) or a non-coffee name must still return None.
    tiers = [{"weight_g": 250, "price": 11.0}]
    assert normalize.normalize_product(None, "https://x.sk/mexico/", "2026-07-08", hints=normalize.Hints(variation_tiers=tiers)) is None
    raw = {"name": "Darčeková poukážka", "packaging": []}
    assert normalize.normalize_product(raw, "https://x.sk/gift/", "2026-07-08", hints=normalize.Hints(variation_tiers=tiers)) is None


# --- normalize_product: blend flag + composition (issue #91) -------------------


def test_normalize_product_stamps_blend_on_origin_sentinel():
    # Existing keyword path ("zmes" in the name) must now also carry the
    # explicit flag, plus the normalized composition when the page lists it.
    raw = {
        "name": "Ranná zmes",
        "roast_type": "Espresso",
        "blend_origins": ["Brazil", "Honduras", "India"],
        "packaging": [{"weight": "250 g", "price": "12,00 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/ranna-zmes/", "2026-07-13")
    assert result["status"] == "ok"
    assert result["origin"] == "Blend"
    assert result["blend"] is True
    assert result["blend_origins"] == ["Brazil", "Honduras", "India"]


def test_normalize_product_single_origin_gets_no_blend_keys():
    raw = {
        "name": "Colombia Huila",
        "origin": "Colombia",
        "roast_type": "Filter",
        "blend": False,
        "packaging": [{"weight": "250 g", "price": "12,00 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/colombia/", "2026-07-13")
    assert result["origin"] == "Colombia"
    assert "blend" not in result
    assert "blend_origins" not in result


# --- normalize_product: incomplete status ------------------------------------


def test_normalize_product_incomplete_when_roast_type_unknown():
    raw = {
        "name": "House Blend",
        "origin": "Brazil",
        "packaging": [{"weight": "250 g", "price": "12,00 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/house-blend/", "2026-07-04")
    assert result["status"] == "incomplete"
    assert result["missing_fields"] == ["roast_type"]


def test_normalize_product_ok_when_all_required_fields_present():
    raw = {
        "name": "Rwanda Kigali",
        "origin": "Rwanda",
        "roast_type": "Filter",
        "packaging": [{"weight": "250 g", "price": "12,50 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/rwanda/", "2026-07-04")
    assert result["status"] == "ok"
    assert "missing_fields" not in result


# --- normalize_product: schema-invalid raw shapes (final-review regressions) --


def test_normalize_product_drops_tier_with_zero_price():
    # "0,00 €" parses to 0.0, not None — must be treated as no price, same as
    # an unparseable price, or an ok-status 0.0 would fail the schema's
    # exclusiveMinimum: 0.
    raw = {"name": "Kenya AA", "packaging": [{"weight": "250 g", "price": "0,00 €"}]}
    assert normalize.normalize_product(raw, "https://x.sk/kenya/", "2026-07-04") is None


def test_normalize_product_nulls_zero_weight_and_marks_incomplete():
    raw = {
        "name": "Kenya AA",
        "origin": "Kenya",
        "roast_type": "filter",
        "packaging": [{"weight": "0 g", "price": "12,00 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/kenya/", "2026-07-04")
    assert result["packaging"][0]["weight_g"] is None
    assert result["status"] == "incomplete"
    assert "weight_g" in result["missing_fields"]
    result["page_hash"] = "deadbeef"
    scrape.validate_entry(result)


def test_normalize_product_incomplete_when_origin_whitespace_only():
    raw = {
        "name": "House Blend",
        "origin": "   ",
        "roast_type": "filter",
        "packaging": [{"weight": "250 g", "price": "12,00 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/house-blend/", "2026-07-04")
    assert result["status"] == "incomplete"
    assert "origin" in result["missing_fields"]
    assert result["origin"] is None
    result["page_hash"] = "deadbeef"
    scrape.validate_entry(result)


def test_normalize_product_keyword_fallback_sets_blend_without_llm_flag():
    # No `blend` flag from the model, but the name reads as a blend — the
    # existing "Blend" origin heuristic still marks it, composition just absent.
    raw = {
        "name": "House Blend",
        "roast_type": "espresso",
        "packaging": [{"weight": "250 g", "price": "10,00 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/house-blend/", "2026-07-13")
    assert result["origin"] == "Blend"
    assert result["blend"] is True
    assert "blend_origins" not in result


def test_normalize_product_single_origin_has_no_blend_fields():
    raw = {
        "name": "Kenya AA",
        "origin": "Kenya",
        "roast_type": "filter",
        "packaging": [{"weight": "250 g", "price": "13,00 €"}],
    }
    result = normalize.normalize_product(raw, "https://x.sk/kenya/", "2026-07-13")
    assert "blend" not in result
    assert "blend_origins" not in result


@pytest.mark.parametrize(
    "text",
    [
        "Praženie OMNIROAST",
        "Stupeň praženia: Omni roast Príprava: filter, espresso",
        "Stredné praženie v štýle omni roast",
        "Praženie Vyberte možnosť Omni",
        "Vhodná na espresso aj filter. Praženie Espresso/ Filter 85",
        "Praženie: Espresso alebo Filter",
    ],
)
def test_extract_stated_roast_type_omni(text):
    assert normalize.extract_stated_roast_type(_soup(f"<p>{text}</p>")) == "omni"


@pytest.mark.parametrize(
    "text, expected",
    [
        # A list of suitable brew methods is not an omni roast.
        ("Použitie: espresso, moka kanvička, filter", "espresso"),
        # A related product's roast must not leak in.
        ("Praženie: Espresso Podobné: Kolumbia Praženie Omni", "espresso"),
        ("Praženie pre moderné espresso, prípadne omni roast", "espresso"),
    ],
)
def test_extract_stated_roast_type_not_omni(text, expected):
    assert normalize.extract_stated_roast_type(_soup(f"<p>{text}</p>")) == expected


OMNI_RAW = {"name": "Funky Filter", "origin": "Colombia", "packaging": [{"weight": "250 g", "price": "14 €"}]}


@pytest.mark.parametrize(
    "raw, hints",
    [
        (OMNI_RAW, normalize.Hints(roast_type="omni")),
        (dict(OMNI_RAW, roast_type="Omni roast"), None),
        (dict(OMNI_RAW, name="Humming Bird, omni roast"), None),
        (OMNI_RAW, normalize.Hints(variation_tiers=[{"weight_g": 250, "price": 14.0, "variant": "Omni"}])),
    ],
)
def test_normalize_products_lists_omni_as_filter_and_espresso(raw, hints):
    result = normalize.normalize_products(raw, "https://x.sk/a/", "2026-12-24", hints)
    assert [(e["roast_type"], e["status"], len(e["packaging"])) for e in result] == [
        ("filter", "ok", 1),
        ("espresso", "ok", 1),
    ]


def test_normalize_products_omni_capsules_stay_capsules():
    raw = dict(OMNI_RAW, name="Omni kapsule Nespresso")
    result = normalize.normalize_products(raw, "https://x.sk/a/", "2026-12-24")
    assert [e["roast_type"] for e in result] == ["nespresso"]


def test_normalize_products_returns_empty_list_when_claude_declined():
    assert normalize.normalize_products(None, "https://x.sk/kava/", "2026-07-04") == []


def test_normalize_products_variation_tiers_bypasses_split_logic():
    # variation_tiers (WooCommerce/Shopify structured data) takes precedence
    # and has no per-tier roast_type concept — splitting stays out of scope
    # for that path even if the raw LLM packaging looks splittable.
    raw = {
        "name": "Colombia Test",
        "origin": "Colombia",
        "roast_type": "Filter",
        "packaging": [
            {"weight": "250 g", "price": "11 €", "roast_type": "Filter"},
            {"weight": "250 g", "price": "11 €", "roast_type": "Espresso"},
        ],
    }
    variation_tiers = [{"weight_g": 250, "price": 11.0}]
    result = normalize.normalize_products(raw, "https://x.sk/colombia/", "2026-07-04", normalize.Hints(variation_tiers=variation_tiers))
    assert len(result) == 1


# --- discover_product_urls (async, offline via FakeCrawler) ------------------


@pytest.mark.asyncio
async def test_discover_product_urls_collects_internal_links():
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/rwanda/", "text": "Rwanda"},
                        {"href": "https://x.sk/kosik/", "text": "Košík"},
                    ]
                },
                url="https://x.sk/",
            )
        }
    )
    discovered, status = await scrape.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert status == "ok"
    assert discovered == {"https://x.sk/rwanda/"}  # /kosik/ filtered out


@pytest.mark.asyncio
async def test_discover_product_urls_strips_query_string_before_dedup():
    # WooCommerce filter-widget/sort/add-to-cart links attach query params to
    # the listing page itself — without stripping them, each variant would be
    # discovered as a distinct URL and re-fetched/re-classified every run.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/shop?filter_hmotnost=250-g", "text": "250g"},
                        {"href": "https://x.sk/shop?add-to-cart=1909", "text": "Add"},
                        {"href": "https://x.sk/rwanda/?utm_source=x", "text": "Rwanda"},
                    ]
                },
                url="https://x.sk/shop",
            )
        }
    )
    discovered, status = await scrape.discover_product_urls(
        crawler, {"url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"}
    )
    assert status == "ok"
    # Both query-string variants of the listing page collapse to the one bare
    # URL, and the tracked product link loses its query string too.
    assert discovered == {"https://x.sk/shop", "https://x.sk/rwanda/"}


@pytest.mark.asyncio
async def test_discover_product_urls_rejects_dangerous_schemes():
    # A poisoned page's link (or a future crawl4ai internal-link change)
    # must never let a javascript:/data: URI reach `discovered` — it's stored
    # verbatim in products.yaml and rendered as a clickable href on the site.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/rwanda/", "text": "Rwanda"},
                        {"href": "javascript:alert(1)", "text": "Kenya"},
                        {"href": "data:text/html,<script>alert(1)</script>", "text": "Guatemala"},
                    ]
                },
                url="https://x.sk/",
            )
        }
    )
    discovered, status = await scrape.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert status == "ok"
    assert discovered == {"https://x.sk/rwanda/"}


@pytest.mark.asyncio
async def test_discover_product_urls_rejects_offdomain_link():
    # An off-domain link (e.g. a phishing pivot injected into a poisoned
    # roaster page) must be dropped even though it otherwise looks like a
    # plausible product link.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/": fake_result(
                html=html,
                links={
                    "internal": [
                        {"href": "https://x.sk/rwanda/", "text": "Rwanda"},
                        {"href": "https://evil-phish.example/kenya/", "text": "Kenya"},
                    ]
                },
                url="https://x.sk/",
            )
        }
    )
    discovered, status = await scrape.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert status == "ok"
    assert discovered == {"https://x.sk/rwanda/"}


@pytest.mark.asyncio
async def test_discover_product_urls_follows_pagination():
    long_text = "x" * 200
    page1 = fake_result(
        html=f'<a rel="next" href="/shop?page=2">Next</a>{long_text}',
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html=long_text,
        links={"internal": [{"href": "https://x.sk/coffee-b/", "text": "B"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1, "https://x.sk/shop?page=2": page2})
    discovered, status = await scrape.discover_product_urls(crawler, {"url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"})
    assert status == "ok"
    assert discovered == {"https://x.sk/coffee-a/", "https://x.sk/coffee-b/"}


@pytest.mark.asyncio
async def test_discover_product_urls_failed_when_first_page_unreachable():
    crawler = FakeCrawler({})  # no responses -> fake_result(success=False)
    discovered, status = await scrape.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert discovered is None
    assert status == "failed"


@pytest.mark.asyncio
async def test_discover_product_urls_needs_js_when_text_too_short():
    crawler = FakeCrawler({"https://x.sk/": fake_result(html="<div>hi</div>")})
    discovered, status = await scrape.discover_product_urls(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert discovered is None
    assert status == "needs_js"


# --- _crawl_listing_links pagination completeness (issue #22) ----------------


@pytest.mark.asyncio
async def test_crawl_listing_links_reports_complete_on_natural_end():
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler({"https://x.sk/": fake_result(html=html, url="https://x.sk/")})
    urls, first_result, pagination_status = await scrape._crawl_listing_links(crawler, "https://x.sk/")
    assert pagination_status == "complete"


@pytest.mark.asyncio
async def test_crawl_listing_links_reports_failed_midway_on_page2_fetch_failure():
    # Page 1 succeeds and links to page 2; page 2's fetch fails outright
    # (not in the fake crawler's responses -> success=False) — a transient
    # timeout mid-pagination, not a natural end.
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1})  # page 2 deliberately absent
    urls, first_result, pagination_status = await scrape._crawl_listing_links(crawler, "https://x.sk/shop")
    assert pagination_status == "failed_midway"
    assert urls == {"https://x.sk/coffee-a/"}  # page 1's links are still returned


@pytest.mark.asyncio
async def test_crawl_listing_links_page1_failure_is_not_failed_midway():
    # A first-page failure is a total discovery failure (reported via
    # first_result being unsuccessful/None), not "partial progress that
    # should be preserved" — pagination_status must stay "complete" so
    # discover_product_urls's existing "failed" handling isn't shadowed by
    # the new partial-discovery path.
    crawler = FakeCrawler({})  # every fetch fails
    urls, first_result, pagination_status = await scrape._crawl_listing_links(crawler, "https://x.sk/")
    assert pagination_status == "complete"
    assert first_result.success is False


@pytest.mark.asyncio
async def test_crawl_listing_links_reports_capped_when_max_pages_hit_with_more_linked():
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html='<a rel="next" href="/shop?page=3">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-b/", "text": "B"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1, "https://x.sk/shop?page=2": page2})
    urls, first_result, pagination_status = await scrape._crawl_listing_links(
        crawler, "https://x.sk/shop", max_pages=2
    )
    assert pagination_status == "capped"
    assert urls == {"https://x.sk/coffee-a/", "https://x.sk/coffee-b/"}


@pytest.mark.asyncio
async def test_crawl_listing_links_not_capped_when_max_pages_hit_with_no_further_link():
    # max_pages happens to equal the true page count exactly, and the last
    # page has no next link — this is a natural end, not a cap; the cap
    # signal must only fire when a further page was left unvisited.
    page1 = fake_result(
        html="x" * 200,  # no next link at all
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1})
    urls, first_result, pagination_status = await scrape._crawl_listing_links(
        crawler, "https://x.sk/shop", max_pages=1
    )
    assert pagination_status == "complete"


# --- discover_product_urls "partial" status (issue #22) ----------------------


@pytest.mark.asyncio
async def test_discover_product_urls_partial_on_mid_pagination_failure(capsys):
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1})
    roaster = {"name": "Test Roastery", "url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"}
    discovered, status = await scrape.discover_product_urls(crawler, roaster)
    assert status == "partial"
    assert discovered == {"https://x.sk/coffee-a/"}
    assert "Test Roastery" in capsys.readouterr().out


@pytest.mark.asyncio
async def test_discover_product_urls_partial_on_max_pages_cap(capsys):
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-a/", "text": "A"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html='<a rel="next" href="/shop?page=3">Next</a>' + "x" * 200,
        links={"internal": [{"href": "https://x.sk/coffee-b/", "text": "B"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler({"https://x.sk/shop": page1, "https://x.sk/shop?page=2": page2})
    roaster = {"name": "Test Roastery", "url": "https://x.sk/shop", "scrape_url": "https://x.sk/shop"}
    discovered, status = await scrape.discover_product_urls(crawler, roaster, max_pages=2)
    assert status == "partial"
    assert discovered == {"https://x.sk/coffee-a/", "https://x.sk/coffee-b/"}
    out = capsys.readouterr().out
    assert "Test Roastery" in out
    assert "MAX_PAGES" in out


# --- discover_roast_type_hints (async, offline via FakeCrawler) --------------


@pytest.mark.asyncio
async def test_discover_roast_type_hints_tags_urls_by_category():
    html_a = "<html><body>listing</body></html>" + "x" * 200
    html_b = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/espresso/": fake_result(
                html=html_a,
                links={"internal": [{"href": "https://x.sk/rwanda/", "text": "Rwanda"}]},
                url="https://x.sk/espresso/",
            ),
            "https://x.sk/filter/": fake_result(
                html=html_b,
                links={"internal": [{"href": "https://x.sk/kenya/", "text": "Kenya"}]},
                url="https://x.sk/filter/",
            ),
        }
    )
    roaster = {
        "url": "https://x.sk/",
        "scrape_url": "https://x.sk/",
        "roast_type_urls": {"espresso": "https://x.sk/espresso/", "filter": "https://x.sk/filter/"},
    }
    hints = await scrape.discover_roast_type_hints(crawler, roaster)
    assert hints == {"https://x.sk/rwanda/": "espresso", "https://x.sk/kenya/": "filter"}


@pytest.mark.asyncio
async def test_discover_roast_type_hints_empty_when_not_configured():
    crawler = FakeCrawler({})
    hints = await scrape.discover_roast_type_hints(crawler, {"url": "https://x.sk/", "scrape_url": "https://x.sk/"})
    assert hints == {}
    assert crawler.calls == []  # no wasted crawl for roasters without the config


@pytest.mark.asyncio
async def test_discover_roast_type_hints_failed_category_contributes_nothing():
    # A failed/unreachable category page is a missing hint, not a roaster
    # failure — the other configured category still contributes normally.
    html = "<html><body>listing</body></html>" + "x" * 200
    crawler = FakeCrawler(
        {
            "https://x.sk/filter/": fake_result(
                html=html,
                links={"internal": [{"href": "https://x.sk/kenya/", "text": "Kenya"}]},
                url="https://x.sk/filter/",
            ),
        }
    )
    roaster = {
        "url": "https://x.sk/",
        "scrape_url": "https://x.sk/",
        "roast_type_urls": {"espresso": "https://x.sk/unreachable/", "filter": "https://x.sk/filter/"},
    }
    hints = await scrape.discover_roast_type_hints(crawler, roaster)
    assert hints == {"https://x.sk/kenya/": "filter"}


# --- process_roaster (async, offline via FakeCrawler) ------------------------


ROASTER = {"name": "Test Roastery", "slug": "test-roastery", "url": "https://x.sk/", "scrape_url": "https://x.sk/"}
LONG_TEXT = "x" * 200


def listing_result(product_urls):
    links = {"internal": [{"href": u, "text": "Coffee"} for u in product_urls]}
    return fake_result(html=LONG_TEXT, links=links, url="https://x.sk/")


@pytest.mark.asyncio
async def test_process_roaster_uses_roast_type_hint_when_page_never_states_it():
    # Site never states roast_type on the product page itself — only the
    # discovery category ("espresso/") it's linked from reveals it.
    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/rwanda/"]),
            "https://x.sk/rwanda/": coffee_page(),
            "https://x.sk/espresso/": fake_result(
                html=LONG_TEXT,
                links={"internal": [{"href": "https://x.sk/rwanda/", "text": "Rwanda"}]},
                url="https://x.sk/espresso/",
            ),
        }
    )
    roaster = dict(ROASTER, roast_type_urls={"espresso": "https://x.sk/espresso/"})

    entries, status = await scrape.process_roaster(crawler, roaster, [], "2026-07-04")
    assert status == "ok"
    assert entries[0]["roast_type"] == "espresso"
    assert entries[0]["status"] == "ok"


@pytest.mark.asyncio
async def test_process_roaster_removes_delisted_product():
    # This run discovers a different, still-live product — "old-coffee" is
    # genuinely gone, not just a suspicious zero-link crawl.
    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/still-here/"]),
            "https://x.sk/still-here/": coffee_page(),
        }
    )

    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "ok"
    assert [e["url"] for e in entries] == ["https://x.sk/still-here/"]


# --- mass-delisting guard (issue #39) -----------------------------------------


def _ok_prior_entry(url, name="Old Coffee"):
    return {
        "name": name,
        "url": url,
        "status": "ok",
        "last_seen": "2026-07-01",
        "packaging": [{"weight_g": 250, "price": 9.0}],
    }


def _single_product_crawler():
    return FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/new-one/"]),
            "https://x.sk/new-one/": coffee_page(),
        }
    )


@pytest.mark.asyncio
async def test_process_roaster_mass_delist_guard_preserves_entries_and_reports_suspect(capsys):
    # A clean-looking discovery that would drop 4 of 4 known-good products
    # in one run is a suspected site redesign, not a real wipeout — priors
    # must survive untouched and the roaster must report "suspect".
    existing = [_ok_prior_entry(f"https://x.sk/old-{i}/", f"Old {i}") for i in range(4)]

    entries, status = await scrape.process_roaster(
        _single_product_crawler(), ROASTER, existing, "2026-07-04"
    )
    assert status == "suspect"
    assert "suspect" in scrape.ROASTER_STATUS_NOTES  # warns in summary/annotations
    urls = {e["url"] for e in entries}
    assert urls == {f"https://x.sk/old-{i}/" for i in range(4)} | {"https://x.sk/new-one/"}
    # preserved exactly like a partial run: untouched, last_seen frozen
    for e in entries:
        if e["url"] != "https://x.sk/new-one/":
            assert e["last_seen"] == "2026-07-01"
    assert "would drop 4 of 4 known products" in capsys.readouterr().out


@pytest.mark.asyncio
async def test_process_roaster_mass_delist_guard_ignores_not_a_product_drops():
    # Tightening the discovery filter (issue #37) legitimately drops
    # hundreds of not_a_product entries at once — that must NOT trip the
    # guard; only ok/incomplete priors count as "known products".
    existing = [
        {
            "url": f"https://x.sk/kategoria-{i}/",
            "status": "not_a_product",
            "last_seen": "2026-07-01",
        }
        for i in range(6)
    ]

    entries, status = await scrape.process_roaster(
        _single_product_crawler(), ROASTER, existing, "2026-07-04"
    )
    assert status == "ok"
    assert [e["url"] for e in entries] == ["https://x.sk/new-one/"]  # noise really dropped


@pytest.mark.asyncio
async def test_process_roaster_mass_delist_guard_floor_lets_small_real_delistings_through():
    # 2 of 3 products delisted clears the fraction but not the
    # MASS_DELIST_GUARD_MIN_DROPPED floor — a tiny catalogue shrinking is
    # ordinary churn, and the drop must go through as a plain "ok" run.
    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/keeper/"]),
            "https://x.sk/keeper/": coffee_page(),
        }
    )
    keeper = _ok_prior_entry("https://x.sk/keeper/", "Keeper")
    existing = [
        keeper,
        _ok_prior_entry("https://x.sk/old-1/", "Old 1"),
        _ok_prior_entry("https://x.sk/old-2/", "Old 2"),
    ]

    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "ok"
    assert [e["url"] for e in entries] == ["https://x.sk/keeper/"]


# --- politeness delay (issue #27) --------------------------------------------


@pytest.mark.asyncio
async def test_politeness_wait_skips_the_first_fetch_then_sleeps(monkeypatch):
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(scrape.asyncio, "sleep", recording_sleep)

    throttle = [True]
    await scrape._politeness_wait(throttle)  # this roaster's very first fetch: no sleep
    assert sleep_calls == []
    await scrape._politeness_wait(throttle)
    await scrape._politeness_wait(throttle)
    assert sleep_calls == [scrape.POLITENESS_DELAY_SECONDS, scrape.POLITENESS_DELAY_SECONDS]


@pytest.mark.asyncio
async def test_politeness_wait_disabled_when_throttle_is_none(monkeypatch):
    # throttle=None is the "fetching a single URL in isolation" case (e.g.
    # a direct unit test of a helper) — never sleeps, regardless of how
    # many times it's called.
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(scrape.asyncio, "sleep", recording_sleep)

    await scrape._politeness_wait(None)
    await scrape._politeness_wait(None)
    assert sleep_calls == []


@pytest.mark.asyncio
async def test_process_roaster_delays_between_same_domain_fetches_but_not_the_first(monkeypatch):
    # One listing fetch + two product fetches = 3 same-domain fetches for
    # this roaster -> exactly 2 politeness sleeps, never before the very
    # first fetch.
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(scrape.asyncio, "sleep", recording_sleep)

    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/rwanda/", "https://x.sk/kenya/"]),
            "https://x.sk/rwanda/": coffee_page(),
            "https://x.sk/kenya/": coffee_page(),
        }
    )

    entries, status = await scrape.process_roaster(crawler, ROASTER, [], "2026-07-04")
    assert status == "ok"
    assert len(entries) == 2
    assert sleep_calls == [scrape.POLITENESS_DELAY_SECONDS, scrape.POLITENESS_DELAY_SECONDS]


@pytest.mark.asyncio
async def test_process_roaster_shares_throttle_across_discovery_hints_and_products(monkeypatch):
    # A roast_type_urls-configured roaster fetches: the main listing, the
    # "espresso" hint category listing, and one product page -> 3 total
    # same-domain fetches -> 2 politeness sleeps. Confirms the throttle
    # flows through discover_product_urls AND discover_roast_type_hints,
    # not just the per-product loop.
    sleep_calls = []

    async def recording_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(scrape.asyncio, "sleep", recording_sleep)

    crawler = FakeCrawler(
        {
            "https://x.sk/": listing_result(["https://x.sk/rwanda/"]),
            "https://x.sk/rwanda/": coffee_page(),
            "https://x.sk/espresso/": fake_result(
                html=LONG_TEXT,
                links={"internal": [{"href": "https://x.sk/rwanda/", "text": "Rwanda"}]},
                url="https://x.sk/espresso/",
            ),
        }
    )
    roaster = dict(ROASTER, roast_type_urls={"espresso": "https://x.sk/espresso/"})

    entries, status = await scrape.process_roaster(crawler, roaster, [], "2026-07-04")
    assert status == "ok"
    assert len(sleep_calls) == 2


# --- process_roaster "partial" discovery (issue #22) --------------------------


@pytest.mark.asyncio
async def test_process_roaster_partial_mid_pagination_failure_preserves_undiscovered_entries():
    # Page 1 discovers "still-here" and links to page 2, whose fetch fails
    # outright (a transient timeout) rather than pagination naturally
    # ending. "old-coffee" is prior data for a URL that was never
    # rediscovered this run (it might well live on the unreached page 2) —
    # it must be preserved, not treated as delisted, and the roaster status
    # must be "partial", not "ok".
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + LONG_TEXT,
        links={"internal": [{"href": "https://x.sk/still-here/", "text": "Coffee"}]},
        url="https://x.sk/shop",
    )
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": page1,  # page 2 deliberately absent -> fetch fails
            "https://x.sk/still-here/": coffee_page(),
        }
    )
    roaster = dict(ROASTER, scrape_url="https://x.sk/shop")
    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(crawler, roaster, existing, "2026-07-04")
    assert status == "partial"
    urls = {e["url"] for e in entries}
    assert urls == {"https://x.sk/old-coffee/", "https://x.sk/still-here/"}
    old = next(e for e in entries if e["url"] == "https://x.sk/old-coffee/")
    # Untouched: last_seen doesn't advance and the stored hash isn't
    # disturbed, so a later successful run still re-extracts it if the page
    # actually changed rather than treating it as freshly confirmed.
    assert old["last_seen"] == "2026-07-01"


@pytest.mark.asyncio
async def test_process_roaster_max_pages_cap_reports_partial_and_preserves_entries():
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + LONG_TEXT,
        links={"internal": [{"href": "https://x.sk/still-here/", "text": "Coffee"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html='<a rel="next" href="/shop?page=3">Next</a>' + LONG_TEXT,  # page 3 never fetched: capped
        links={"internal": []},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": page1,
            "https://x.sk/shop?page=2": page2,
            "https://x.sk/still-here/": coffee_page(),
        }
    )
    roaster = dict(ROASTER, scrape_url="https://x.sk/shop")
    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",  # would only ever appear on the unreached page 3
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(
        crawler, roaster, existing, "2026-07-04", max_pages=2
    )
    assert status == "partial"
    urls = {e["url"] for e in entries}
    assert urls == {"https://x.sk/old-coffee/", "https://x.sk/still-here/"}


@pytest.mark.asyncio
async def test_process_roaster_full_natural_pagination_still_drops_delisted_and_reports_ok():
    # Regression guard: pagination that runs across multiple pages but
    # completes naturally (no cap, no mid-run failure) must keep behaving
    # exactly as before "partial" was introduced — genuinely-delisted priors
    # are dropped and the status stays "ok", not "partial".
    page1 = fake_result(
        html='<a rel="next" href="/shop?page=2">Next</a>' + LONG_TEXT,
        links={"internal": [{"href": "https://x.sk/still-here/", "text": "Coffee"}]},
        url="https://x.sk/shop",
    )
    page2 = fake_result(
        html=LONG_TEXT,  # no further next link -> natural end
        links={"internal": [{"href": "https://x.sk/also-here/", "text": "Coffee"}]},
        url="https://x.sk/shop?page=2",
    )
    crawler = FakeCrawler(
        {
            "https://x.sk/shop": page1,
            "https://x.sk/shop?page=2": page2,
            "https://x.sk/still-here/": coffee_page(),
            "https://x.sk/also-here/": coffee_page(),
        }
    )
    roaster = dict(ROASTER, scrape_url="https://x.sk/shop")
    existing = [
        {
            "name": "Old Coffee",
            "url": "https://x.sk/old-coffee/",
            "status": "ok",
            "last_seen": "2026-07-01",
            "packaging": [{"weight_g": 250, "price": 9.0}],
        }
    ]
    entries, status = await scrape.process_roaster(crawler, roaster, existing, "2026-07-04")
    assert status == "ok"
    assert {e["url"] for e in entries} == {"https://x.sk/still-here/", "https://x.sk/also-here/"}


@pytest.mark.asyncio
async def test_process_roaster_keeps_existing_entries_on_listing_failure():
    crawler = FakeCrawler({})  # listing fetch fails
    existing = [{"name": "Old Coffee", "url": "https://x.sk/old-coffee/"}]
    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "failed"
    assert entries == existing


@pytest.mark.asyncio
async def test_process_roaster_zero_discovered_with_existing_is_needs_js_not_wipeout():
    crawler = FakeCrawler({"https://x.sk/": listing_result([])})
    existing = [{"name": "Old Coffee", "url": "https://x.sk/old-coffee/"}]
    entries, status = await scrape.process_roaster(crawler, ROASTER, existing, "2026-07-04")
    assert status == "needs_js"
    assert entries == existing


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
    scrape.validate_entry(entry)  # must not raise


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
    scrape.validate_entry(entry)  # must not raise


def test_validate_entry_accepts_not_a_product():
    entry = {
        "url": "https://x.sk/kosik/",
        "status": "not_a_product",
        "last_seen": "2026-07-04",
    }
    scrape.validate_entry(entry)  # must not raise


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
    with pytest.raises(Exception):
        scrape.validate_entry(entry)


# --- normalize_process ---------------------------------------------------------


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("Washed", "washed"),
        ("Umytá", "washed"),
        ("Natural", "natural"),
        ("Prírodná", "natural"),
        ("Honey", "honey"),
        ("Pulped natural, 900-1050 masl", "honey"),
        ("Semi-washed", "honey"),
        ("Anaerobic fermentation", "anaerobic"),
        ("Carbonic maceration", "carbonic-maceration"),
        ("Giling Basah", "wet-hulled"),
        ("Some experimental co-ferment", "other"),
        (None, None),
        ("", None),
    ],
)
def test_normalize_process(raw, expected):
    assert normalize.normalize_process(raw) == expected


# --- run() (checkpointing / per-roaster error isolation, issue #23) ---------


class FakeWebCrawler:
    """Duck-typed async-context-manager stand-in for crawl4ai's AsyncWebCrawler.

    run() only ever awaits `__aenter__`/`__aexit__` on it (via
    AsyncExitStack) before handing it to process_roaster — which is itself
    monkeypatched in these tests — so no arun()/network behavior is needed.
    """

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False


def three_roasters():
    return [
        {"name": "Roaster One", "slug": "roaster-one", "url": "https://a.sk/", "scrape_url": "https://a.sk/", "metadata": {"city": "Bratislava"}},
        {"name": "Roaster Two", "slug": "roaster-two", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
        {"name": "Roaster Three", "slug": "roaster-three", "url": "https://c.sk/", "scrape_url": "https://c.sk/", "metadata": {"city": "Bratislava"}},
    ]


def write_roasters_yaml(path, roasters):
    path.write_text(yaml.safe_dump({"roasters": roasters}))


@pytest.mark.asyncio
async def test_run_checkpoints_save_products_after_each_roaster(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    save_calls = []
    real_save_products = scrape.save_products

    def spy_save_products(products, path=scrape.PRODUCTS_PATH):
        save_calls.append(len(products))
        return real_save_products(products, path)

    monkeypatch.setattr(scrape, "save_products", spy_save_products)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    # One checkpoint save per roaster, not just one at the very end — and
    # each successive checkpoint has one more roaster's worth of data than
    # the last, confirming it isn't just called 3 times with the same
    # (fully-built) dict.
    assert len(save_calls) == len(roasters)
    assert save_calls == [1, 2, 3]

    on_disk = scrape.load_products(products_path)
    assert set(on_disk.keys()) == {"roaster-one", "roaster-two", "roaster-three"}


@pytest.mark.asyncio
async def test_run_isolates_roaster_exception_and_continues(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        if roaster["slug"] == "roaster-two":
            raise ValueError("boom: simulated bug processing roaster two")
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    # Should not raise — the exception on roaster-two must be caught and
    # isolated, letting roaster-three still be processed.
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    on_disk = scrape.load_products(products_path)
    assert on_disk["roaster-one"] == [{"name": "Roaster One", "url": "https://a.sk/p"}]
    # roaster-two blew up before producing any entries — no data invented,
    # existing (empty, first-run) entries preserved as-is.
    assert on_disk["roaster-two"] == []
    assert on_disk["roaster-three"] == [{"name": "Roaster Three", "url": "https://c.sk/p"}]


@pytest.mark.asyncio
async def test_run_records_failed_status_for_roaster_that_raised(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        if roaster["slug"] == "roaster-two":
            raise RuntimeError("simulated failure")
        return [], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    out = capsys.readouterr().out
    assert "Roaster One: ok" in out
    assert "Roaster Two: failed" in out
    assert "Roaster Three: ok" in out
    # issue #38: every summary line carries the roaster's own processing
    # duration so a run creeping toward the job timeout shows which
    # roasters to look at.
    assert re.search(r"Roaster One: ok \(\d+s, \d+ products\)", out)
    assert re.search(r"Roaster Two: failed \(\d+s, \d+ products\)", out)


@pytest.mark.asyncio
async def test_run_preserves_prior_roaster_entries_when_it_later_raises(monkeypatch, tmp_path):
    # A roaster that previously had good data, and this run's process_roaster
    # call blows up before returning anything: the crash must not wipe out
    # that roaster's existing products.yaml entries.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Roaster Two", "slug": "roaster-two", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    prior_entry = {
        "name": "Old Coffee",
        "url": "https://b.sk/old-coffee/",
        "origin": "Rwanda",
        "process": None,
        "roast_type": "filter",
        "status": "ok",
        "last_seen": "2026-07-01",
        "packaging": [{"weight_g": 250, "price": 12.5}],
    }
    scrape.save_products({"roaster-two": [prior_entry]}, products_path)

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        raise ValueError("boom")

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    on_disk = scrape.load_products(products_path)
    assert on_disk["roaster-two"] == [prior_entry]


@pytest.mark.asyncio
async def test_run_checkpointing_survives_later_fatal_crash(monkeypatch, tmp_path):
    # Simulates a genuinely-fatal crash that happens OUTSIDE the per-roaster
    # try/except (e.g. a disk error in save_products itself) partway through
    # the run — the whole point of per-roaster checkpointing (issue #23) is
    # that the roasters processed before the crash are already durably on
    # disk, not just held in memory.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    real_save_products = scrape.save_products
    call_count = {"n": 0}

    def crashing_save_products(products, path=scrape.PRODUCTS_PATH):
        call_count["n"] += 1
        if call_count["n"] == 3:
            raise OSError("simulated disk failure on the third checkpoint")
        return real_save_products(products, path)

    monkeypatch.setattr(scrape, "save_products", crashing_save_products)

    with pytest.raises(OSError):
        await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    # The crash happened on the 3rd checkpoint write, so the 2nd checkpoint
    # (roaster-one + roaster-two) already made it to disk before the crash.
    on_disk = scrape.load_products(products_path)
    assert set(on_disk.keys()) == {"roaster-one", "roaster-two"}


# --- run() cross-roaster concurrency (issue #27) -----------------------------


@pytest.mark.asyncio
async def test_run_processes_roasters_concurrently_not_sequentially(monkeypatch, tmp_path):
    # Give each fake process_roaster a real await point (like a genuine
    # network fetch would be) so the event loop actually gets a chance to
    # interleave them. A strictly sequential run() would produce
    # start/end/start/end/start/end; true concurrency produces every
    # "start" before any "end" (all 3 roasters overlap).
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # This test needs asyncio.sleep(0) to genuinely yield control (to prove
    # real interleaving) — undo the autouse fixture's no-op stub, which
    # would otherwise also swallow this explicit sleep(0) since it patches
    # the same shared asyncio module object that `import asyncio` above
    # refers to. process_roaster itself is fully replaced by the fake
    # below, so no *real* politeness delay is at risk of firing here.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    events = []
    in_flight = {"current": 0, "peak": 0}

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        events.append(("start", roaster["slug"]))
        in_flight["current"] += 1
        in_flight["peak"] = max(in_flight["peak"], in_flight["current"])
        await asyncio.sleep(0)  # yields control, standing in for real network I/O
        in_flight["current"] -= 1
        events.append(("end", roaster["slug"]))
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    starts = [i for i, (kind, _) in enumerate(events) if kind == "start"]
    ends = [i for i, (kind, _) in enumerate(events) if kind == "end"]
    assert len(starts) == len(ends) == 3
    assert max(starts) < min(ends), f"expected all starts before any end, got {events}"
    assert in_flight["peak"] >= 2  # genuinely overlapped, not one-at-a-time

    # Checkpointing still lands every roaster's data correctly under
    # concurrency, whatever order they actually completed in.
    on_disk = scrape.load_products(products_path)
    assert on_disk == {
        "roaster-one": [{"name": "Roaster One", "url": "https://a.sk/p"}],
        "roaster-two": [{"name": "Roaster Two", "url": "https://b.sk/p"}],
        "roaster-three": [{"name": "Roaster Three", "url": "https://c.sk/p"}],
    }


@pytest.mark.asyncio
async def test_run_times_out_a_stuck_roaster_and_keeps_its_entries(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    monkeypatch.setattr(scrape, "ROASTER_TIMEOUT_SECONDS", 0.05)
    roasters = [
        {"name": n, "slug": n, "url": f"https://{n}.sk/", "scrape_url": f"https://{n}.sk/", "metadata": {"city": "Bratislava"}}
        for n in ("stuck", "fine")
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    prior = {"url": "https://stuck.sk/a", "status": "not_a_product", "last_seen": "2026-07-01", "page_hash": "h"}
    scrape.save_products({"stuck": [prior]}, products_path)
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        if roaster["slug"] == "stuck":
            await asyncio.Event().wait()
        return [], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")

    statuses = scrape.load_scrape_status(status_path)
    assert (statuses["stuck"]["status"], statuses["fine"]["status"]) == ("failed", "ok")
    assert scrape.load_products(products_path)["stuck"] == [prior]


@pytest.mark.asyncio
async def test_fetch_product_pages_pairs_each_url_with_its_own_page():
    urls = [f"https://x.sk/{i}" for i in range(5)]
    crawler = FakeCrawler({u: fake_result(html=u) for u in urls})
    results = await scrape._fetch_product_pages(crawler, urls, None)
    assert {u: r.html for u, r in results.items()} == {u: u for u in urls}


@pytest.mark.asyncio
async def test_run_respects_cross_roaster_concurrency_limit(monkeypatch, tmp_path):
    # More roasters than CROSS_ROASTER_CONCURRENCY — peak concurrent
    # in-flight processing must never exceed the semaphore's limit.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # See test_run_processes_roasters_concurrently_not_sequentially: restore
    # real asyncio.sleep so this test's own sleep(0) actually yields.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = [
        {"name": f"Roaster {i}", "slug": f"roaster-{i}", "url": f"https://r{i}.sk/", "scrape_url": f"https://r{i}.sk/", "metadata": {"city": "Bratislava"}}
        for i in range(scrape.CROSS_ROASTER_CONCURRENCY * 2)
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    in_flight = {"current": 0, "peak": 0}

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        in_flight["current"] += 1
        in_flight["peak"] = max(in_flight["peak"], in_flight["current"])
        await asyncio.sleep(0)
        in_flight["current"] -= 1
        return [], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    assert in_flight["peak"] == scrape.CROSS_ROASTER_CONCURRENCY


@pytest.mark.asyncio
async def test_run_isolates_roaster_exception_under_real_concurrency(monkeypatch, tmp_path):
    # Same guarantee as test_run_isolates_roaster_exception_and_continues,
    # but with a real await point in each fake process_roaster so the
    # roasters genuinely overlap — a raise inside one concurrently-running
    # task must not cancel or otherwise disturb the others.
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # See test_run_processes_roasters_concurrently_not_sequentially: restore
    # real asyncio.sleep so this test's own sleep(0) actually yields.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        await asyncio.sleep(0)
        if roaster["slug"] == "roaster-two":
            raise ValueError("boom: simulated bug processing roaster two")
        await asyncio.sleep(0)
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    # Should not raise — the exception on roaster-two must be caught and
    # isolated, letting roaster-one and roaster-three still complete.
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    on_disk = scrape.load_products(products_path)
    assert on_disk["roaster-one"] == [{"name": "Roaster One", "url": "https://a.sk/p"}]
    assert on_disk["roaster-two"] == []
    assert on_disk["roaster-three"] == [{"name": "Roaster Three", "url": "https://c.sk/p"}]


@pytest.mark.asyncio
async def test_run_checkpoint_lock_serializes_concurrent_saves(monkeypatch, tmp_path):
    # Every roaster's checkpoint save dumps the WHOLE products dict —
    # instrument save_products to detect any overlap between two
    # concurrent calls (which would indicate a torn/interleaved write).
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    # See test_run_processes_roasters_concurrently_not_sequentially: restore
    # real asyncio.sleep so this test's own sleep(0) actually yields.
    monkeypatch.setattr(scrape.asyncio, "sleep", _REAL_ASYNCIO_SLEEP)
    roasters = three_roasters()
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        await asyncio.sleep(0)
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    real_save_products = scrape.save_products
    concurrent_calls = {"active": 0, "max_overlap": 0}

    def instrumented_save_products(products, path=scrape.PRODUCTS_PATH):
        concurrent_calls["active"] += 1
        concurrent_calls["max_overlap"] = max(concurrent_calls["max_overlap"], concurrent_calls["active"])
        try:
            return real_save_products(products, path)
        finally:
            concurrent_calls["active"] -= 1

    monkeypatch.setattr(scrape, "save_products", instrumented_save_products)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=tmp_path / "scrape_status.yaml", history_path=tmp_path / "price_history.csv")

    assert concurrent_calls["max_overlap"] == 1
    on_disk = scrape.load_products(products_path)
    assert set(on_disk.keys()) == {"roaster-one", "roaster-two", "roaster-three"}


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

    scrape.write_github_step_summary(statuses, summary_path=str(summary_path))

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

    scrape.write_github_step_summary(statuses, summary_path=str(summary_path))

    content = summary_path.read_text()
    assert content.startswith("# Previous step's summary\n")
    assert "## Scrape run health" in content


def test_write_github_step_summary_reads_env_var_when_no_path_given(monkeypatch, tmp_path):
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    statuses = _statuses_by_slug(failed=["broken-roaster"])

    scrape.write_github_step_summary(statuses)

    assert "Broken Roaster" in summary_path.read_text()


def test_write_github_step_summary_noop_without_env_var(monkeypatch):
    # Not set locally (guard case from the issue) — must not raise, must not
    # try to write anywhere.
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    scrape.write_github_step_summary(_statuses_by_slug(ok=["kavoholik"]))  # no exception


def test_emit_warning_annotations_only_for_non_ok(capsys):
    statuses = _statuses_by_slug(ok=["kavoholik"], failed=["broken-roaster"], needs_js=["js-roaster"])

    scrape.emit_warning_annotations(statuses)

    out = capsys.readouterr().out
    assert "::warning::Roaster 'Broken Roaster' has status 'failed'" in out
    assert "::warning::Roaster 'Js Roaster' has status 'needs_js'" in out
    assert "Kavoholik" not in out


def test_emit_warning_annotations_silent_when_all_ok(capsys):
    scrape.emit_warning_annotations(_statuses_by_slug(ok=["kavoholik", "ready-after"]))
    assert capsys.readouterr().out == ""


# --- build_scrape_status_records --------------------------------------------


def test_build_scrape_status_records_first_ok_run_has_zero_streak():
    records = scrape.build_scrape_status_records(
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
    run1 = scrape.build_scrape_status_records(
        _statuses_by_slug(failed=["broken-roaster"]), "2026-07-06", previous=None
    )
    assert run1["broken-roaster"]["consecutive_non_ok"] == 1

    run2 = scrape.build_scrape_status_records(
        _statuses_by_slug(failed=["broken-roaster"]), "2026-07-13", previous=run1
    )
    assert run2["broken-roaster"]["consecutive_non_ok"] == 2
    assert run2["broken-roaster"]["last_run"] == "2026-07-13"
    assert run2["broken-roaster"]["status"] == "failed"


def test_build_scrape_status_records_resets_streak_on_recovery():
    run1 = scrape.build_scrape_status_records(
        _statuses_by_slug(failed=["flaky-roaster"]), "2026-07-06", previous=None
    )
    assert run1["flaky-roaster"]["consecutive_non_ok"] == 1

    run2 = scrape.build_scrape_status_records(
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
    records = scrape.build_scrape_status_records(
        _statuses_by_slug(ok=["kavoholik"]), "2026-07-06", previous=previous
    )
    assert records["untouched-roaster"] == previous["untouched-roaster"]
    assert records["kavoholik"]["consecutive_non_ok"] == 0


def test_build_scrape_status_records_partial_and_needs_js_count_as_non_ok():
    records = scrape.build_scrape_status_records(
        _statuses_by_slug(partial=["partial-roaster"], needs_js=["js-roaster"]),
        "2026-07-06",
        previous=None,
    )
    assert records["partial-roaster"]["consecutive_non_ok"] == 1
    assert records["js-roaster"]["consecutive_non_ok"] == 1


# --- load_scrape_status / save_scrape_status ---------------------------------


def test_save_and_load_scrape_status_roundtrip(tmp_path):
    path = tmp_path / "scrape_status.yaml"
    records = {
        "kavoholik": {"name": "Kavoholik", "status": "ok", "last_run": "2026-07-06", "consecutive_non_ok": 0},
        "broken-roaster": {
            "name": "Broken Roaster",
            "status": "failed",
            "last_run": "2026-07-06",
            "consecutive_non_ok": 3,
        },
    }
    scrape.save_scrape_status(records, path)

    loaded = scrape.load_scrape_status(path)
    assert loaded == records
    # Structural sanity check on the on-disk YAML shape.
    raw = yaml.safe_load(path.read_text())
    assert set(raw["broken-roaster"]) == {"name", "status", "last_run", "consecutive_non_ok"}


def test_load_scrape_status_missing_file_returns_empty_dict(tmp_path):
    assert scrape.load_scrape_status(tmp_path / "does-not-exist.yaml") == {}


def test_load_scrape_status_coerces_yaml_date_back_to_string(tmp_path):
    path = tmp_path / "scrape_status.yaml"
    path.write_text("roaster:\n  name: Roaster\n  status: failed\n  last_run: 2026-07-06\n  consecutive_non_ok: 1\n")
    loaded = scrape.load_scrape_status(path)
    assert loaded["roaster"]["last_run"] == "2026-07-06"
    assert isinstance(loaded["roaster"]["last_run"], str)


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
    scrape.escalate_repeated_failures(records)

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
    scrape.escalate_repeated_failures(records)
    assert capsys.readouterr().out == ""


def test_escalate_repeated_failures_respects_custom_threshold(capsys):
    records = {
        "roaster": {"name": "Roaster", "status": "failed", "last_run": "2026-07-06", "consecutive_non_ok": 1},
    }
    scrape.escalate_repeated_failures(records, threshold=1)
    assert "::error::Roaster 'Roaster' has been non-ok for 1 consecutive runs" in capsys.readouterr().out


# --- run() integration: scrape_status.yaml persisted end-to-end -------------


@pytest.mark.asyncio
async def test_run_persists_scrape_status_with_consecutive_non_ok_tracking(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Broken Roaster", "slug": "broken-roaster", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
        {"name": "Good Roaster", "slug": "good-roaster", "url": "https://g.sk/", "scrape_url": "https://g.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        if roaster["slug"] == "broken-roaster":
            return existing_entries, "failed"
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    # Run 1: broken-roaster fails for the first time.
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = scrape.load_scrape_status(status_path)
    assert records["broken-roaster"]["status"] == "failed"
    assert records["broken-roaster"]["consecutive_non_ok"] == 1
    assert records["good-roaster"]["status"] == "ok"
    assert records["good-roaster"]["consecutive_non_ok"] == 0

    # Run 2: broken-roaster fails again — streak must climb to 2. Recreate
    # products.yaml's roaster entry so the second run starts from what the
    # first run actually persisted (mirrors a real second cron run).
    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = scrape.load_scrape_status(status_path)
    assert records["broken-roaster"]["consecutive_non_ok"] == 2
    assert records["good-roaster"]["consecutive_non_ok"] == 0


@pytest.mark.asyncio
async def test_run_resets_consecutive_non_ok_when_roaster_recovers(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Flaky Roaster", "slug": "flaky-roaster", "url": "https://f.sk/", "scrape_url": "https://f.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    call_count = {"n": 0}

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        call_count["n"] += 1
        if call_count["n"] <= 2:  # both tries of the first run
            return existing_entries, "failed"
        return [{"name": roaster["name"], "url": roaster["url"] + "p"}], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = scrape.load_scrape_status(status_path)
    assert records["flaky-roaster"]["consecutive_non_ok"] == 1

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")
    records = scrape.load_scrape_status(status_path)
    assert records["flaky-roaster"]["status"] == "ok"
    assert records["flaky-roaster"]["consecutive_non_ok"] == 0


@pytest.mark.asyncio
async def test_run_emits_warning_and_writes_step_summary_for_non_ok_roaster(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "step_summary.md"))
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Broken Roaster", "slug": "broken-roaster", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        return existing_entries, "failed"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")

    out = capsys.readouterr().out
    assert "::warning::Roaster 'Broken Roaster' has status 'failed'" in out

    summary_path = tmp_path / "step_summary.md"
    assert summary_path.exists()
    assert "Broken Roaster" in summary_path.read_text()


@pytest.mark.asyncio
async def test_run_escalates_after_three_consecutive_non_ok_runs(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Broken Roaster", "slug": "broken-roaster", "url": "https://b.sk/", "scrape_url": "https://b.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    products_path = tmp_path / "products.yaml"
    status_path = tmp_path / "scrape_status.yaml"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        return existing_entries, "failed"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    for _ in range(3):
        await scrape.run(roasters_path=roasters_path, products_path=products_path, status_path=status_path, history_path=tmp_path / "price_history.csv")

    out = capsys.readouterr().out
    assert "::error::Roaster 'Broken Roaster' has been non-ok for 3 consecutive runs" in out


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
    rows = scrape.build_price_history_rows(_history_products(), "2026-07-12", {})
    # only the ok entry contributes — incomplete/not_a_product never do
    assert [(r["weight_g"], r["price"]) for r in rows] == [(250, 12.5), (1000, 39.0)]
    assert all(r["date"] == "2026-07-12" and r["roaster"] == "roaster-a" for r in rows)


def test_build_price_history_rows_appends_only_changed_prices():
    last = {
        ("roaster-a", "https://a.sk/rwanda/", 250, "", ""): 12.5,   # unchanged
        ("roaster-a", "https://a.sk/rwanda/", 1000, "", ""): 35.0,  # changed 35 -> 39
    }
    rows = scrape.build_price_history_rows(_history_products(), "2026-07-12", last)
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
    rows = scrape.build_price_history_rows(products, "2026-07-12", last)
    # Only the ground tier is new/changed — the whole-bean tier's price is
    # unchanged and must not be re-recorded just because a same-weight
    # sibling tier exists.
    assert [(r["price"], r["variant"]) for r in rows] == [(48.0, "Ground")]


def test_price_history_round_trip_last_wins(tmp_path):
    path = tmp_path / "price_history.csv"
    scrape.append_price_history(
        [
            {"date": "2026-07-05", "roaster": "r", "url": "https://a.sk/x/", "weight_g": 250, "price": 10.0, "name": "X"},
        ],
        path,
    )
    scrape.append_price_history(
        [
            {"date": "2026-07-12", "roaster": "r", "url": "https://a.sk/x/", "weight_g": 250, "price": 11.0, "name": "X"},
        ],
        path,
    )
    assert path.read_text().splitlines()[0] == "date,roaster,url,weight_g,price,name,variant,roast_type,correction"  # header once
    last = scrape.load_last_known_prices(path)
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
    assert scrape.load_last_known_prices(path) == {("r", "https://a.sk/x/", 250, "", ""): 10.0}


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
    assert scrape.load_last_known_prices(path) == {("r", "https://a.sk/x/", 1000, "", ""): 48.0}


def test_append_price_history_no_rows_is_a_no_op(tmp_path):
    path = tmp_path / "price_history.csv"
    scrape.append_price_history([], path)
    assert not path.exists()  # a no-change week must not create/touch the file


def test_load_last_known_prices_skips_malformed_rows(tmp_path):
    path = tmp_path / "price_history.csv"
    path.write_text(
        "date,roaster,url,weight_g,price,name,variant\n"
        "2026-07-05,r,https://a.sk/x/,250,10.0,X,\n"
        "2026-07-06,r,https://a.sk/x/,not-a-weight,11.0,X,\n"
    )
    assert scrape.load_last_known_prices(path) == {("r", "https://a.sk/x/", 250, "", ""): 10.0}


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
        rows = scrape.build_price_history_rows(products, day, scrape.load_last_known_prices(path))
        scrape.append_price_history(rows, path)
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
    rows = scrape.build_price_history_rows(_duplicate_tier_products(), "2026-07-14", last)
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
        rows = scrape.build_price_history_rows(products, day, scrape.load_last_known_prices(path))
        scrape.append_price_history(rows, path)
        return [(r["roast_type"], r["price"]) for r in rows]

    assert run_once("2026-07-15") == []
    products["roaster-a"][1]["packaging"][0]["price"] = 12.0
    assert run_once("2026-07-16") == [("espresso", 12.0)]
    assert run_once("2026-07-17") == []


@pytest.mark.asyncio
async def test_run_appends_price_history_for_ok_products(monkeypatch, tmp_path):
    monkeypatch.setattr(scrape, "AsyncWebCrawler", FakeWebCrawler)
    roasters = [
        {"name": "Roaster A", "slug": "roaster-a", "url": "https://a.sk/", "scrape_url": "https://a.sk/", "metadata": {"city": "Bratislava"}},
    ]
    roasters_path = tmp_path / "roasters.yaml"
    write_roasters_yaml(roasters_path, roasters)
    history_path = tmp_path / "price_history.csv"

    async def fake_process_roaster(crawler, roaster, existing_entries, today, max_pages=scrape.MAX_PAGES):
        return [
            {
                "name": "Rwanda",
                "url": "https://a.sk/rwanda/",
                "status": "ok",
                "last_seen": today,
                "packaging": [{"weight_g": 250, "price": 12.5}],
            }
        ], "ok"

    monkeypatch.setattr(scrape, "process_roaster", fake_process_roaster)

    await scrape.run(roasters_path=roasters_path, products_path=tmp_path / "products.yaml", status_path=tmp_path / "scrape_status.yaml", history_path=history_path)
    lines = history_path.read_text().splitlines()
    assert len(lines) == 2  # header + one observation

    # identical second run appends nothing
    await scrape.run(roasters_path=roasters_path, products_path=tmp_path / "products.yaml", status_path=tmp_path / "scrape_status.yaml", history_path=history_path)
    assert len(history_path.read_text().splitlines()) == 2


# ── Data integrity: stored origins stay canonical (see also issue #14) ──────
# normalize_origin() gates new extractions through coffee_origins.yaml, but
# entries written before that gating existed kept raw LLM text forever
# (hash-gating never re-extracts an unchanged page) — "Huila", "Svet",
# "Indonézie" and friends each became a bogus origin filter option and a
# mangled landing-page slug (/origins/indon-zie/). Guard the artifact
# itself so a regression from any cause fails CI, not just the normalizer.


def test_products_yaml_origins_are_canonical():
    products = scrape.load_products()
    canonical = set(normalize.load_country_aliases().values()) | {"Blend"}
    bad = [
        (slug, entry.get("name"), value)
        for slug, entries in products.items()
        for entry in entries
        for value in [entry.get("origin"), *(entry.get("blend_origins") or [])]
        if value is not None and value not in canonical
    ]
    assert bad == [], f"non-canonical origins stored in products.yaml: {bad}"


# ── Issue #143: non-coffee URL path & keyword filters ──────────────────────


def test_non_coffee_keywords_include_tea_and_accessories():
    # Keywords are matched diacritic-free, so only the stripped forms are listed.
    for word in ("cajik", "zavaralo", "termoska", "pouzite", "second hand", "setkacka", "kaviar", "kavica"):
        assert word in normalize.NON_COFFEE_KEYWORDS
    assert "caj" in normalize.NON_COFFEE_FOOD_WORDS


def test_is_non_coffee_url_detects_teapots():
    assert scrape._is_non_coffee_url("https://example.sk/zaváralo/thermos") is True
    assert scrape._is_non_coffee_url("https://example.sk/termoska/classic") is True
    assert scrape._is_non_coffee_url("https://example.sk/príslušenstvo/filter") is True
    assert scrape._is_non_coffee_url("https://example.sk/accessories/mug") is True
    assert scrape._is_non_coffee_url("https://example.sk/gear/pump") is True


def test_is_non_coffee_url_detects_accessories():
    assert scrape._is_non_coffee_url("https://example.sk/kávovar/drip") is True
    assert scrape._is_non_coffee_url("https://example.sk/mlynok/ceramic") is True
    assert scrape._is_non_coffee_url("https://example.sk/kávovar/v4") is True
    assert scrape._is_non_coffee_url("https://example.sk/mlynky/burgr") is True


def test_is_non_coffee_url_detects_segment_match():
    # segment-based: "cajik" / "čaj" as path component
    assert scrape._is_non_coffee_url("https://example.sk/cajik/abc") is True
    assert scrape._is_non_coffee_url("https://example.sk/čaj/premium") is True
    assert scrape._is_non_coffee_url("https://example.sk/caj/blend") is True


def test_is_non_coffee_url_allows_coffee():
    assert scrape._is_non_coffee_url("https://example.sk/capsules/espresso") is False
    assert scrape._is_non_coffee_url("https://example.sk/brand/ethiopia-natural") is False
    assert scrape._is_non_coffee_url("https://example.sk/kava-espresso-roast") is False
    assert scrape._is_non_coffee_url("https://example.sk/drip-bag/brazil") is False


def test_is_non_coffee_url_no_false_positive_on_longer_segments():
    # A product slug containing "caj" or "cajik" as substring should NOT match
    # (segment matching only matches exact path segments)
    assert scrape._is_non_coffee_url("https://example.sk/some-cajik-product") is False
    assert scrape._is_non_coffee_url("https://example.sk/moje-caj-kava") is False


# ── Issue #144: deduplicate packaging tiers with same weight + price ──────


def test_deduplicate_packaging_preserves_different_weights():
    packaging = [
        {"weight_g": 250, "price": 8.90, "variant": "Whole bean"},
        {"weight_g": 500, "price": 15.90, "variant": "Ground"},
    ]
    result = normalize._deduplicate_packaging(packaging)
    assert len(result) == 2


def test_deduplicate_packaging_removes_exact_duplicates():
    packaging = [
        {"weight_g": 250, "price": 8.90, "variant": "Whole bean"},
        {"weight_g": 250, "price": 8.90, "variant": "Ground"},  # different variant → both kept
    ]
    result = normalize._deduplicate_packaging(packaging)
    assert len(result) == 2


def test_deduplicate_packaging_removes_identical_tiers():
    packaging = [
        {"weight_g": 250, "price": 8.90},
        {"weight_g": 250, "price": 8.90},  # exact duplicate
    ]
    result = normalize._deduplicate_packaging(packaging)
    assert len(result) == 1


def test_deduplicate_packaging_different_prices_different_weights():
    packaging = [
        {"weight_g": 250, "price": 8.90},
        {"weight_g": 250, "price": 9.50},  # same weight, diff price → different triplet → both kept
    ]
    result = normalize._deduplicate_packaging(packaging)
    assert len(result) == 2


def test_deduplicate_packaging_empty():
    result = normalize._deduplicate_packaging([])
    assert result == []


def test_deduplicate_packaging_single_entry():
    result = normalize._deduplicate_packaging([{"weight_g": 250, "price": 8.90}])
    assert len(result) == 1


def test_deduplicate_packaging_null_weights():
    packaging = [
        {"weight_g": None, "price": 5.00},
        {"weight_g": None, "price": 5.00},  # both null → same key → dedup
    ]
    result = normalize._deduplicate_packaging(packaging)
    assert len(result) == 1


# --- extra listings, variant URLs, listing retry, accepted delistings ---------


def _listing_roaster(**overrides):
    return dict(
        {"name": "X", "url": "https://x.sk/", "scrape_url": "https://x.sk/espresso/"}, **overrides
    )


@pytest.mark.asyncio
async def test_discover_product_urls_unions_extra_scrape_urls():
    crawler = FakeCrawler(
        {
            "https://x.sk/espresso/": listing_result(["https://x.sk/a/", "https://x.sk/b/"]),
            "https://x.sk/filter/": listing_result(["https://x.sk/b/", "https://x.sk/c/"]),
        }
    )
    roaster = _listing_roaster(extra_scrape_urls=["https://x.sk/filter/"])
    discovered, status = await scrape.discover_product_urls(crawler, roaster)
    assert status == "ok"
    assert discovered == {"https://x.sk/a/", "https://x.sk/b/", "https://x.sk/c/"}


@pytest.mark.asyncio
@pytest.mark.parametrize("extra", [None, fake_result(html="<html><body>x</body></html>")])
async def test_discover_product_urls_partial_when_extra_listing_unreadable(extra, capsys):
    # Products only the broken listing links to are unseen, not delisted.
    responses = {"https://x.sk/espresso/": listing_result(["https://x.sk/a/"])}
    if extra is not None:
        responses["https://x.sk/filter/"] = extra
    roaster = _listing_roaster(extra_scrape_urls=["https://x.sk/filter/"])
    discovered, status = await scrape.discover_product_urls(FakeCrawler(responses), roaster)
    assert status == "partial"
    assert discovered == {"https://x.sk/a/"}
    assert "https://x.sk/filter/" in capsys.readouterr().out


class _FlakyCrawler:
    """Fails the first `failures` fetches with `error`, then serves a listing."""

    def __init__(self, error, failures=1, raises=False):
        self.error, self.failures, self.raises, self.calls = error, failures, raises, 0

    async def arun(self, url, config=None):
        self.calls += 1
        if self.calls > self.failures:
            return listing_result(["https://x.sk/a/"])
        if self.raises:
            raise RuntimeError(self.error)
        result = fake_result(success=False)
        result.error_message = self.error
        return result


@pytest.mark.asyncio
@pytest.mark.parametrize("raises", [False, True])
async def test_listing_fetch_retries_once_on_timeout(raises):
    crawler = _FlakyCrawler("Error: Request timed out: ", raises=raises)
    discovered, status = await scrape.discover_product_urls(crawler, _listing_roaster())
    assert (discovered, status, crawler.calls) == ({"https://x.sk/a/"}, "ok", 2)


@pytest.mark.asyncio
async def test_listing_fetch_gives_up_after_one_retry():
    crawler = _FlakyCrawler("Connection failed: refused", failures=5)
    assert await scrape.discover_product_urls(crawler, _listing_roaster()) == (None, "failed")
    assert crawler.calls == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error",
    [
        "HTTP request failed: HTTP 404: Unexpected status code",
        "HTTP request failed: HTTP 503: Unexpected status code",
        "Blocked by anti-bot protection: HTTP 403 with HTML content",
        "Blocked by anti-bot protection: Cloudflare JS challenge",
    ],
)
async def test_listing_fetch_never_retries_a_refusal(error):
    crawler = _FlakyCrawler(error)
    assert await scrape.discover_product_urls(crawler, _listing_roaster()) == (None, "failed")
    assert crawler.calls == 1


@pytest.mark.parametrize(
    "url",
    [
        "https://x.sk/action/Language/changeLanguage/",
        "https://x.sk/klient/zabudnute-heslo/",
        "https://x.sk/eshop/page/2/",
        "https://x.sk/en/pages/kontakty",
        "https://x.sk/wp-content/uploads/Reklamacia25.pdf",
    ],
)
def test_looks_like_product_link_rejects_platform_plumbing(url):
    assert not scrape.looks_like_product_link(url)


def test_collapse_prestashop_variants_keeps_stored_url():
    old = "https://x.sk/kava/17231-19852-flowertron.html"
    new = "https://x.sk/kava/17231-19853-flowertron.html"
    assert scrape.collapse_prestashop_variants({new}, [_ok_prior_entry(old)]) == {old}


def test_collapse_prestashop_variants_prefers_good_entry_over_not_a_product():
    good = "https://x.sk/kava/5-20-kena.html"
    junk = "https://x.sk/kava/5-10-kena.html"
    entries = [{"url": junk, "status": "not_a_product"}, _ok_prior_entry(good)]
    assert scrape.collapse_prestashop_variants({junk}, entries) == {good}


def test_collapse_prestashop_variants_dedupes_new_products_only_by_id_and_slug():
    urls = {
        "https://x.sk/kava/482-91-decaf.html",
        "https://x.sk/kava/482-decaf.html",
        "https://x.sk/kava/483-decaf.html",
        "https://x.sk/15-kava",
        "https://x.sk/produkt/kena/",
    }
    collapsed = scrape.collapse_prestashop_variants(urls, [])
    assert collapsed == urls - {"https://x.sk/kava/482-decaf.html"}


@pytest.mark.asyncio
async def test_process_roaster_variant_id_change_is_not_a_delisting():
    prior = [_ok_prior_entry(f"https://x.sk/kava/{i}-1-c{i}.html") for i in range(4)]
    urls = [f"https://x.sk/kava/{i}-2-c{i}.html" for i in range(4)]
    crawler = FakeCrawler({"https://x.sk/": listing_result(urls)})
    kept, status = await scrape.process_roaster(crawler, ROASTER, prior, "2026-07-04")
    assert status == "ok"
    assert {e["url"] for e in kept} == {e["url"] for e in prior}


@pytest.mark.asyncio
async def test_accept_delist_before_drops_only_entries_last_seen_before_it():
    prior = [_ok_prior_entry(f"https://x.sk/old-{i}/") for i in range(4)]
    roaster = dict(ROASTER, accept_delist_before="2026-07-02")
    kept, status = await scrape.process_roaster(
        _single_product_crawler(), roaster, prior, "2026-07-04"
    )
    assert status == "ok"
    assert [e["url"] for e in kept] == ["https://x.sk/new-one/"]

    # Seen on or after the date: the guard still protects them.
    roaster = dict(ROASTER, accept_delist_before="2026-07-01")
    kept, status = await scrape.process_roaster(
        _single_product_crawler(), roaster, prior, "2026-07-04"
    )
    assert status == "suspect"
    assert len(kept) == 5


def test_roaster_schema_accepts_new_keys_and_rejects_bad_ones():
    roaster = _listing_roaster(
        slug="x",
        metadata={"city": "Trnava"},
        extra_scrape_urls=["https://x.sk/filter/"],
        accept_delist_before="2026-12-24",
    )
    scrape.jsonschema.validate(roaster, scrape.ROASTERS_SCHEMA)
    for bad in ({"extra_scrape_urls": []}, {"accept_delist_before": "yesterday"}):
        with pytest.raises(scrape.jsonschema.ValidationError):
            scrape.jsonschema.validate(dict(roaster, **bad), scrape.ROASTERS_SCHEMA)


# --- content classification (2026-12-24) -------------------------------------


@pytest.mark.parametrize(
    "name",
    [
        "Zrnková káva Guatemala – 100 % arabica s čokoládou a citrusom",
        "Brazília chocolate - výberová - espresso",
        "Casa del Caffe CHOCOLAT zrnková káva 1 kg",
        "Bolívia Yungas – zrnková káva s jablkom v čokoláde",
        "Peru Mestiza Cajamarca",
        "Costa Rica Escalera",
        "Kolumbia kakao a karamel",  # tasting note next to a country
        "Espresso čokoláda",  # tasting note next to a coffee word
    ],
)
def test_is_coffee_keeps_coffees_with_tasting_note_words(name):
    assert normalize.is_coffee(name) is True


@pytest.mark.parametrize(
    "name",
    [
        "Callebaut horká čokoláda 2kg",
        "Callebaut mliečna čokoláda 2kg sweet",
        "Horúca čokoláda",
        "Biely čaj",
        "CASCARA - čaj z kávových čerešní",
        "CASCARA COSTA-RICA HACIENDA SONORA",
        "Ecm Classika Pid",
        "NITRO COLD BREW TONIC",
    ],
)
def test_is_coffee_drops_drinks_and_gear(name):
    assert normalize.is_coffee(name) is False


@pytest.mark.parametrize(
    "text, expected",
    [("3 x 200g", 600), ("3x200g", 600), ("4x250 g", 1000), ("2 × 1 kg", 2000), ("V60 200g", 200)],
)
def test_parse_weight_multipack(text, expected):
    assert normalize.parse_weight(text) == expected


def test_normalize_product_multipack_name_scales_the_single_pack_weight():
    raw = {"name": "Balíček DOBRODRUH 3 x 200g", "packaging": [{"weight": "200 g", "price": "30 €"}]}
    result = normalize.normalize_product(raw, "https://x.sk/b/", "2026-12-24")
    assert result["packaging"][0]["weight_g"] == 600


def test_normalize_origin_alias_only_at_word_start():
    assert normalize.normalize_origin(None, "Chinchiná Colombia") == "Colombia"
    assert normalize.normalize_origin(None, "Chinchiná") is None


def test_normalize_origin_multi_country_blend():
    assert normalize.normalize_origin("Brazil", "Espresso Blend Brazil / India") == "Blend"
    assert normalize.normalize_origin("Brazília, India", "Dom") == "Blend"
    assert normalize.normalize_origin("Colombia", "Colombia Huila") == "Colombia"


@pytest.mark.parametrize(
    "name, model, hint, expected",
    [
        ("Capsule Nespresso Brazil", "Filter", "filter", "nespresso"),
        ("Brazil drip bag", "Espresso", None, "drip-bag"),
        ("Milkyway espresso blend", "Filter", "filter", "espresso"),
        ("FUNKY FILTER", "Espresso", "espresso", "filter"),
        ("Espresso / Filter Brazil", "Filter", "espresso", "espresso"),  # both = no signal
        ("Brazil Santos", "Filter", "espresso", "espresso"),
        ("Brazil Santos", "Filter", None, "filter"),
    ],
)
def test_normalize_product_roast_type_precedence(name, model, hint, expected):
    raw = {"name": name, "roast_type": model, "packaging": [{"weight": "250 g", "price": "9 €"}]}
    result = normalize.normalize_product(raw, "https://x.sk/a/", "2026-12-24", normalize.Hints(roast_type=hint))
    assert result["roast_type"] == expected


@pytest.mark.parametrize(
    "html, expected",
    [
        ("<p>Káva vhodná na : Espresso, Kotogo, Zalievaná káva</p>", "espresso"),
        ("<p>Vhodná na</p> <p>espresso</p>", "espresso"),
        ("<p>Praženie: <select><option>Vyberte možnosť</option><option>Filter</option></select></p>", "filter"),
        ("<p>Príprava - V60, Chemex</p>", "filter"),
        ("<p>Praženie pre moderné espresso. Vhodnejšie bude praženie na filter.</p>", "espresso"),
        ("<p>Profil praženia: omni</p><p>Použitie: pákový kávovar</p>", "omni"),
        ("<p>Prazena na takzvane moderne espresso. Vhodna priprava na moderne espresso</p>", "espresso"),
        ("<p>Mletie: <select><option>Espresso</option><option>V60/Batch brew</option></select></p>", None),
        ("<p>Mletá na filter</p>", None),
        ("<script>praženie: filter</script>", None),
    ],
)
def test_extract_stated_roast_type(html, expected):
    assert normalize.extract_stated_roast_type(_soup(html)) == expected


def test_normalize_products_splits_structured_tiers_by_roast_type():
    tiers = [
        {"weight_g": 250, "price": 9.0, "variant": "Praženie: Filter"},
        {"weight_g": 250, "price": 10.0, "variant": "Praženie: Moderné espresso"},
        {"weight_g": 1000, "price": 30.0, "variant": "espresso tmave"},
    ]
    raw = {"name": "Kenya", "packaging": []}
    hints = normalize.Hints(variation_tiers=tiers, roast_type="filter")
    result = normalize.normalize_products(raw, "https://x.sk/k/", "2026-12-24", hints)
    assert [(e["roast_type"], e["packaging"]) for e in result] == [
        ("filter", [{"weight_g": 250, "price": 9.0}]),
        ("espresso", [{"weight_g": 250, "price": 10.0}, {"weight_g": 1000, "price": 30.0}]),
    ]
    assert tiers[0]["variant"] == "Praženie: Filter"  # input not mutated


def test_normalize_products_does_not_split_on_grind_options():
    tiers = [
        {"weight_g": 250, "price": 9.0, "variant": "Espresso"},
        {"weight_g": 250, "price": 9.0, "variant": "Zrnková"},
    ]
    result = normalize.normalize_products(
        {"name": "Kenya"}, "https://x.sk/k/", "2026-12-24", normalize.Hints(variation_tiers=tiers, roast_type="filter")
    )
    assert len(result) == 1
    assert result[0]["roast_type"] == "filter"
    assert len(result[0]["packaging"]) == 2


def test_extract_woocommerce_variations_expands_any_prazenie_from_the_select():
    variations = [
        {
            "attributes": {"attribute_pa_mletie": "zrnko", "attribute_pa_velkost-balenia": "250g", "attribute_pa_prazenie": ""},
            "display_price": 9,
        }
    ]
    html = (
        f"<form data-product_variations='{json.dumps(variations)}'>"
        "<select name='attribute_pa_prazenie'><option value=''>Vyberte</option>"
        "<option value='espresso-tmave'>E</option><option value='filter-svetle'>F</option></select></form>"
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html))
    assert [t["variant"] for t in tiers] == ["espresso tmave", "filter svetle"]


def test_price_history_split_url_is_not_a_price_change():
    tier = {"weight_g": 250, "price": 9.0}
    products = {
        "r": [
            {"url": "u", "status": "ok", "name": "K", "roast_type": roast, "packaging": [tier]}
            for roast in ("filter", "espresso")
        ]
    }
    assert scrape.build_price_history_rows(products, "2026-12-24", {("r", "u", 250, "", ""): 9.0}) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("listing_ok", [True, False])
async def test_process_roaster_purges_non_coffee_priors(listing_ok):
    url = "https://x.sk/choc/"
    pages = {"https://x.sk/": fake_result(success=False)}
    if listing_ok:
        pages = {
            "https://x.sk/": listing_result([url]),
            url: coffee_page("Horúca čokoláda"),
        }
    prior = {
        "name": "Horúca čokoláda", "url": url, "status": "ok", "last_seen": "2026-07-01",
        "packaging": [{"weight_g": 250, "price": 5.0}],
    }
    entries, _ = await scrape.process_roaster(
        FakeCrawler(pages), ROASTER, [prior, dict(prior)], "2026-12-24"
    )
    assert [e["status"] for e in entries] == ["not_a_product"]
    assert entries[0]["url"] == url


@pytest.mark.parametrize(
    "name", ["Kostarika Bach – nepražená", "Zelená káva čistá", "Green Coffee Brazil", "Limitovaná edícia tričiek"]
)
def test_unroasted_beans_and_shirts_are_not_coffee(name):
    assert not normalize.is_coffee(name)


# --- extract_upgates_variations ----------------------------------------------


def _upgates_html(labels, prices, currency="EUR", selects=1):
    options = [{"id": str(i), "price": {"withVat": p, "withoutVat": 1}} for i, p in enumerate(prices)]
    blob = json.dumps({"currency": currency, "product": {"options": options}})
    select = "".join(f'<option value="{i}">{label}</option>' for i, label in enumerate(labels))
    select = f'<select class="variantsObject"><option value="--">Vyberte ...</option>{select}</select>'
    return f"<html><script>var upgates = {blob};upgates.callEvents=[];</script><body>{select * selects}</body></html>"


def test_extract_upgates_variations_pairs_labels_with_prices_in_page_order():
    tiers = normalize.extract_upgates_variations(
        _soup(_upgates_html(["omni 250g", "omni 1kg", "omni 100g"], [16.9, 59, 9]))
    )
    assert tiers == [
        {"weight_g": 250, "price": 16.9, "variant": "omni"},
        {"weight_g": 1000, "price": 59.0, "variant": "omni"},
        {"weight_g": 100, "price": 9.0, "variant": "omni"},
    ]


@pytest.mark.parametrize(
    "html",
    [
        "<html><body>plain</body></html>",
        _upgates_html(["espresso 250g", "espresso 500g"], [8.9]),
        _upgates_html(["250g"], [8.9], currency="CZK"),
        _upgates_html(["250g"], [8.9], selects=2),
        '<script>var upgates = {"product": null};</script><select class="variantsObject"></select>',
        '<script>var upgates = {broken</script><select class="variantsObject"></select>',
    ],
)
def test_extract_upgates_variations_gives_up_when_it_cannot_pair(html):
    assert normalize.extract_upgates_variations(_soup(html)) == []


def test_upgates_tiers_split_into_one_entry_per_roast():
    tiers = normalize.extract_upgates_variations(
        _soup(_upgates_html(["espresso 250g", "filter 250g", "espresso 500g", "filter 500g"], [11.5, 11.5, 18.6, 20.7]))
    )
    raw = {"name": "Sumatra Gayo", "origin": "Indonesia", "packaging": [{"price": "11,50 €", "weight": "250 g"}]}
    entries = normalize.normalize_products(raw, "https://x.sk/s/", "2026-12-25", normalize.Hints(variation_tiers=tiers))
    got = {e["roast_type"]: [(p["weight_g"], p["price"]) for p in e["packaging"]] for e in entries}
    assert got == {"espresso": [(250, 11.5), (500, 18.6)], "filter": [(250, 11.5), (500, 20.7)]}
    assert {e["status"] for e in entries} == {"ok"}
