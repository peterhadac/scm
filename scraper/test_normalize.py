"""Tests for normalize.py: shop-platform data and our controlled vocabularies."""

import json
import re

import pytest
from bs4 import BeautifulSoup

import normalize
import storage


def _soup(html):
    """Build a BeautifulSoup the same way process_roaster does (issue #27:
    the extraction helpers now take an already-parsed soup instead of a raw
    HTML string, since a product page used to be re-parsed from scratch by
    each one of them)."""
    return BeautifulSoup(html or "", normalize.HTML_PARSER)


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
    tiers = normalize.extract_woocommerce_variations(_soup(WOO_VARIATIONS_HTML).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert tiers == [{"weight_g": 250, "price": 11.5}]


def test_extract_woocommerce_variations_reads_a_size_under_any_attribute_name():
    variations = [
        {"attributes": {"attribute_pa_variant-kosik": "220g-zrnkova"}, "display_price": 11.9},
        {"attributes": {"attribute_pa_variant-kosik": "zrnkova"}, "display_price": 23.8},
    ]
    html = f"<form data-product_variations='{json.dumps(variations)}'></form>"
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert tiers == [{"weight_g": 220, "price": 11.9, "variant": "zrnkova"}]


def test_extract_woocommerce_variations_takes_no_size_from_one_of_several_unnamed_attributes():
    variations = [{"attributes": {"attribute_darcek": "100g-vzorka", "attribute_mletie": "zrno"}, "display_price": 15}]
    html = f"<form data-product_variations='{json.dumps(variations)}'></form>"
    assert normalize.extract_woocommerce_variations(_soup(html).form) == []


def test_ground_green_coffee_is_not_roasted_coffee():
    assert not normalize.is_coffee("GREENPRESSO – zelená mletá káva, 100% arabika")


def test_extract_woocommerce_variations_ignores_clothing_sizes():
    variations = [{"attributes": {"attribute_velkost": "XL"}, "display_price": 29}]
    html = f"<form data-product_variations='{json.dumps(variations)}'></form>"
    assert normalize.extract_woocommerce_variations(_soup(html).form) == []


def test_extract_woocommerce_variations_absent_returns_empty():
    tiers = normalize.extract_woocommerce_variations(_soup("<html><body>no form here</body></html>").form)
    assert tiers == []


def test_extract_woocommerce_variations_malformed_json_returns_raw_and_empty_tiers():
    html = '<form data-product_variations="not valid json"></form>'
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert tiers == [{"weight_g": 250, "price": 11.0}]


def test_extract_woocommerce_variations_skips_unparseable_weight():
    # No "hmotnost" (weight) attribute key on this variation at all.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_sposob-prazenia&quot;:&quot;espresso&quot;},"
        "&quot;display_price&quot;:11}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert tiers == []


def test_extract_woocommerce_variations_skips_zero_and_missing_price():
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;250-g&quot;},"
        "&quot;display_price&quot;:0},"
        "{&quot;attributes&quot;:{&quot;attribute_pa_hmotnost&quot;:&quot;1000-g&quot;}}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert tiers == []


def test_extract_woocommerce_variations_non_list_json_returns_raw_and_empty_tiers():
    # Well-formed JSON that isn't a list (e.g. a bare number) must degrade
    # gracefully rather than raising when iterated.
    html = '<form data-product_variations="5"></form>'
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert tiers == []


def test_extract_woocommerce_variations_skips_non_dict_attributes():
    # A variation whose "attributes" value isn't an object must be skipped,
    # not raise, when .items() would otherwise be called on it.
    html = (
        '<form data-product_variations="'
        "[{&quot;attributes&quot;:&quot;x&quot;,&quot;display_price&quot;:11}]"
        '"></form>'
    )
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert tiers == []


def test_woocommerce_extraction_helpers_accept_a_pre_parsed_soup():
    # issue #27: all four extraction helpers take an already-built
    # BeautifulSoup, not a raw HTML string, so process_roaster can parse a
    # product page once and reuse the soup across all of them. Passing a
    # BeautifulSoup object in directly (no HTML string in sight) is the
    # contract this locks in.
    soup = BeautifulSoup(WOO_VARIATIONS_HTML, normalize.HTML_PARSER)
    assert isinstance(normalize.extract_woocommerce_variations(soup.form), list)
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
        f'<form id="product-detail-form"><input type="hidden" name="productId" value="{product_id}" /></form>'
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


@pytest.mark.parametrize("own_form", [True, False])
def test_extract_shoptet_variations_ignores_a_related_products_form(own_form):
    html = _shoptet_html(SHOPTET_RECORDS)
    related = '<form><input type="hidden" name="productId" value="1284" /></form>'
    html = html.replace("<form", f"{related}<form") if own_form else re.sub("<form.*</form>", related, html)
    tiers = normalize.extract_shoptet_variations(_soup(html))
    assert {t["price"] for t in tiers} == ({17.0, 34.0} if own_form else set())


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


@pytest.mark.parametrize(
    "name, expected",
    [
        ("Hawaii 100% Kona Coffee", "Hawaii"),
        ("Káva z Havaja", "Hawaii"),
        ("Havajská káva", "Hawaii"),
        ("Hawai Kona", "Hawaii"),
        ("Hawaii Blend", "Blend"),
        ("Káva Havajský orech", None),
        ("Hawaiian Hazelnut", None),
        ("Kona", None),
    ],
)
def test_normalize_origin_hawaii_is_a_place_not_a_flavour(name, expected):
    assert normalize.normalize_origin(None, name) == expected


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


@pytest.mark.parametrize(
    "name",
    [
        "Káva Zlaté Zrnko – Top3 kávy na moku 600g (Kolumbia, Mária, Rómeo)",
        "Káva Zlaté Zrnko – Spoznaj najpredávanejšie 1000g (Emília, Brazília, Rómeo, India, Otello)",
        "Darčeková krabička s kávou Zlaté Zrnko – Emília, Brazília, Rómeo 3x200g",
        "Káva, čerstvo pražená, zrnková: 3 kávy (Kolumbia, Mária, Rómeo)",
    ],
)
def test_normalize_origin_country_listed_among_a_sets_coffees_is_blend(name):
    assert normalize.normalize_origin(None, name) == "Blend"


@pytest.mark.parametrize(
    ("name", "country"),
    [
        ("Peru Idelso, Paul, Marcelino geisha", "Peru"),
        ("Kenya AA, Nyeri, SL28 káva 250g", "Kenya"),
        ("Kolumbia, Huila, Castillo, SCA 86 káva", "Colombia"),
        ("Etiópia Sidamo, Bensa, Heirloom 74158 káva", "Ethiopia"),
        ("Ethiopia Yirgacheffe, Gedeb, Worka 2x250g", "Ethiopia"),
        ("Brazília Santos, natural, pražená 3x200g", "Brazil"),
        ("Peru, bio, fair trade (6x1kg)", "Peru"),
        ("Zrnková káva, Brazília Santos, natural 3x200g", "Brazil"),
        ("Pražená, zrnková, Kolumbia 3x1kg", "Colombia"),
        ("Espresso, India Monsooned Malabar, AA 3x200g", "India"),
    ],
)
def test_normalize_origin_one_coffee_with_commas_keeps_its_country(name, country):
    assert normalize.normalize_origin(None, name) == country


def test_normalize_origin_stated_origin_beats_a_list_in_the_name():
    assert normalize.normalize_origin("Kolumbia", "Top3 kávy (Kolumbia, Mária, Rómeo)") == "Colombia"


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
    storage.validate_entry(result)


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
    storage.validate_entry(result)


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


def test_normalize_products_reads_nespresso_as_a_roast_option():
    # A shop whose capsules differ from its beans only by "ROAST: NESPRESSO ORIGINAL".
    raw = {"name": "LUO", "origin": "China"}
    tiers = [{"weight_g": 300, "price": 12.0, "variant": "Nespresso original"}, {"weight_g": 200, "price": 10.0, "variant": "Filter"}]
    result = normalize.normalize_products(raw, "https://x.sk/luo/", "2026-12-27", normalize.Hints(variation_tiers=tiers))
    assert [(e["roast_type"], e["packaging"]) for e in result] == [
        ("filter", [{"weight_g": 200, "price": 10.0}]),
        ("nespresso", [{"weight_g": 300, "price": 12.0}]),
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


# ── Issue #143: non-coffee keyword filters ─────────────────────────────────


def test_non_coffee_keywords_include_tea_and_accessories():
    # Keywords are matched diacritic-free, so only the stripped forms are listed.
    for word in ("cajik", "zavaralo", "termoska", "pouzite", "second hand", "setkacka", "kaviar", "kavica"):
        assert word in normalize.NON_COFFEE_KEYWORDS
    assert "caj" in normalize.NON_COFFEE_FOOD_WORDS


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
        "Raw tyčinka Lesná zmes s prírodným jódom SET 10x25g",
        "SUŠENÉ thajské baby banány, 90g",
        "Pressovar NIVONA NICR 1030",
        "Bialetti Moka Express – moka kanvička na 1 šálku, čierna, 50 ml",
        "Hario V60 Glass Brewing Kit – sklenený set na filtrovanú kávu",
        "Loveramics Egg Espresso podšálka k 80 ml šálke",
        "Comandante C40 MK4 Nitro Copper Mountain",
        "SET 10ks detských raw tyčiniek s prírodným jódom",
        "Home Barista – kurz prípravy kávy",
        "Drevená darčeková krabica na 1kg kávu",
        "Darčeková krabička s 2x sypaným čajom previazaná motúzom",
        "Kávové zrná v horkej čokoláde",
    ],
)
def test_is_coffee_drops_drinks_and_gear(name):
    assert normalize.is_coffee(name) is False


@pytest.mark.parametrize("name", [
    "Vianočná krabička SVETLÉ PRAŽENIE", "Darčeková krabička mix 6 káv", "Kolumbia v horkej čokoláde",
    "Krabička našich najlepších káv 4x100g", "Darčeková krabica Najobľúbenejšie kávy", "Vianočná krabička na espresso",
    "Brazil Santos – chocolate milk & hazelnut", "Workshop Blend",
])
def test_a_box_of_coffees_or_a_flavour_stays_a_coffee(name):
    assert normalize.is_coffee(name)


def test_words_that_only_look_like_a_country():
    assert normalize._countries_in("indie blend") == []
    assert normalize._countries_in("zmes z brazilie, ako v kaviarnach v australii") == ["Brazil"]
    assert normalize._countries_in("supremo | australian coffee company, know-how z australie") == []
    assert normalize._countries_in("australia skybury plantation") == ["Australia"]
    assert normalize._countries_in("arabika z brazilie a indie") == ["Brazil", "India"]
    # San Lucas Tolimán is in Guatemala.
    assert normalize._countries_in("san lucas toliman") == []
    assert normalize._countries_in("planadas, tolima") == ["Colombia"]
    assert normalize._countries_in("vietor z indickeho oceanu, indicky ocean, syndicka kava, timorsky hybrid") == []


@pytest.mark.parametrize(
    "text, country",
    [
        *((f"{form} robusta", "India") for form in ("indicka", "indickej", "indicku", "indickou", "indicke", "indickych")),
        ("brazilskej arabiky", "Brazil"),
        ("kolumbijskej arabiky", "Colombia"),
        ("etiopskej arabiky", "Ethiopia"),
        ("s ovocnou ethiopiou", "Ethiopia"),
        ("kenskej arabiky", "Kenya"),
        ("mexickej arabiky", "Mexico"),
        ("kostarickej arabiky", "Costa Rica"),
        ("panamskej arabiky", "Panama"),
        ("indonezskej arabiky", "Indonesia"),
        ("tanzanskej arabiky", "Tanzania"),
    ],
)
def test_a_country_is_known_by_its_adjective(text, country):
    assert normalize._countries_in(text) == [country]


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
    tiers = normalize.extract_woocommerce_variations(_soup(html).form)
    assert [t["variant"] for t in tiers] == ["espresso tmave", "filter svetle"]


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


def test_multipack_with_the_unit_written_out():
    # Lighthouse sells five coffees as "5x200gramov"; it was read as one 200 g bag.
    assert normalize.parse_weight("5x200gramov") == 1000
    assert normalize.parse_weight("5x500 gramov") == 2500


@pytest.mark.parametrize(
    "variant, expected",
    [
        ("na esspreso moka", ("espresso", "")),
        ("na filter", ("filter", "")),
        ("filterroast", ("filter", "")),
        ("espressoroast", ("espresso", "")),
        ("tmave espresso", ("espresso", "")),
        ("Stredne tmavé (na espresso)", ("espresso", "")),
        ("Svetlé (na filter)", ("filter", "")),
        ("Old School Espresso", ("espresso", "")),
        ("Automat", ("espresso", "Automat")),
        # How it is ground, not roasted.
        ("mleta na filter", None),
        ("jemne mletie espresso", None),
    ],
)
def test_roast_options_in_the_shops_own_words(variant, expected):
    assert normalize.split_roast_variant(variant) == expected


@pytest.mark.parametrize("label, expected", [("Filter Roast", ("filter", "")), ("prazena na espresso", ("espresso", ""))])
def test_a_roast_option_leaves_no_other_label(label, expected):
    assert normalize.split_roast_variant(label) == expected


def _offer_table(axis, *rows):
    body = "".join(
        f'<tr itemprop="offers"><td itemprop="identifier">X</td><td>{size}</td><td>{option}</td>'
        f'<td><span itemprop="priceCurrency" content="EUR"></span><span itemprop="price" content="{price}"></span></td></tr>'
        for size, option, price in rows
    )
    return _soup(f"<table><tr><th>Kód</th><th>Hmotnosť</th><th>{axis}</th><th>Cena</th></tr>{body}</table>")


def test_offer_table_keeps_an_option_only_when_it_changes_the_price_or_is_a_roast():
    grinds = _offer_table("Mletie", ("250 g", "Zrno", "5.00"), ("250 g", "Na filter", "5.00"), ("1 kg", "Zrno", "18.00"), ("1 kg", "Na filter", "19.00"))
    assert normalize.extract_offer_table_variations(grinds) == [
        {"weight_g": 250, "price": 5.0, "variant": ""},
        {"weight_g": 1000, "price": 18.0, "variant": "Mletie: Zrno"},
        {"weight_g": 1000, "price": 19.0, "variant": "Mletie: Na filter"},
    ]
    roasts = _offer_table("Praženie", ("250 g", "Espresso", "5.00"), ("250 g", "Filter", "5.00"))
    assert [t["variant"] for t in normalize.extract_offer_table_variations(roasts)] == ["Praženie: Espresso", "Praženie: Filter"]


@pytest.mark.parametrize(
    "price_html, price",
    [
        # Incuple: `display_price` keeps the old price.
        ('<span class="price"><del><span class="amount">9,50 €</span></del> <ins><span class="amount">7,60 €</span></ins></span>', 7.6),
        ('<span class="price"><ins><span class="amount">7,60 €</span></ins></span> získate až <ins>9 Kreditov</ins>', 7.6),
        # Epera Coffee: points, no sale.
        ('<span class="price"><span class="amount">9,50 €</span></span> získate až 9 Kreditov', 9.5),
        # With and without VAT: no telling which one is paid.
        ('<span class="price"><ins><span class="amount">7,60 €</span> <span class="amount">6,18 €</span></ins></span>', 9.5),
        ("", 9.5),
    ],
)
def test_woocommerce_option_on_sale(price_html, price):
    variations = json.dumps([{"attributes": {"attribute_pa_hmotnost": "200-g"}, "display_price": 9.5, "price_html": price_html}])
    html = f"<form data-product_variations='{variations}'></form>"
    assert normalize.extract_woocommerce_variations(_soup(html).form) == [{"weight_g": 200, "price": price}]
