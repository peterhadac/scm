"""Extraction rules, checked against trimmed copies of real shop pages.

Each fixture's expected facts were compared with the page by hand. When a rule
changes to read a new page, add that page here so no other shop breaks unseen.
"""

import json
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml
from bs4 import BeautifulSoup

import compare_rules
import discovery
import normalize
import rules
import storage

FIXTURES = Path(__file__).parent / "fixtures"
TODAY = "2026-12-26"
SELECTORS = {r["slug"]: r.get("selectors") for r in storage.load_roasters()}


@pytest.mark.parametrize(("slug", "css"), [(slug, css) for slug, chosen in SELECTORS.items() for css in (chosen or {}).values()])
def test_every_configured_selector_is_valid(slug, css):
    # An invalid one raises on every page of that roaster.
    BeautifulSoup("", "html.parser").select(css)


def read(html, **kwargs):
    return rules.read_page(html, "https://shop.test/p", TODAY, **kwargs)


def facts(reading):
    return [
        (e["origin"], e["process"], e["roast_type"], [(t["weight_g"], t["price"]) for t in e["packaging"]])
        for e in reading.entries
    ]


def page(body, name="Colombia Huila", price="10.00", head=""):
    return (
        f'<html><head><title>{name} | Shop</title><meta property="product:price:amount" content="{price}">{head}</head>'
        f"<body><main><h1>{name}</h1>{body}</main></body></html>"
    )


@pytest.mark.parametrize(
    "fixture, slug, name, expected",
    [
        ("woocommerce", "goriffee", "Kenya Kirimahiga AB Washed",
         [("Kenya", "washed", "espresso", [(250, 14.0), (1000, 54.0)])]),
        ("shoptet", "jungle-roastery", "HONDURAS - Café Organico",
         [("Honduras", "washed", "espresso", [(1000, 46.0), (250, 13.0)])]),
        ("upgates", "suca-roastery", "Vietnam Langbiang double washed",
         [("Vietnam", "washed", "filter", [(250, 10.0), (500, 18.8)]),
          ("Vietnam", "washed", "espresso", [(250, 10.0), (500, 18.8)])]),
        # Only the selected size has a price, so the 1 kg bag is left out.
        ("prestashop_blend", "alternativ-coffee", "Strawberry Kiss - jahodová káva",
         [("Blend", None, "filter", [(250, 12.82)]), ("Blend", None, "espresso", [(250, 12.82)])]),
        ("json_ld_sizes", "sweet-beans-coffee", "Christmas Filter Blend",
         [("Blend", "other", "filter", [(200, 16.2), (500, 35.1), (1000, 53.1)])]),
        ("microdata", "coffeein", "Káva 15 rokov COFFEEIN Espresso (200 g, zrnková káva)",
         [("Blend", None, "espresso", [(200, 8.49)])]),
        # The roast is an option of the order form, in each shop's own words.
        ("roast_options_filter_moka", "kava-vitazov", "Brazília",
         [("Brazil", None, "filter", [(1000, 29.9), (500, 16.9)]), ("Brazil", None, "espresso", [(1000, 29.9), (500, 16.9)])]),
        ("roast_options_joined", "diamonds-roastery", "Rwanda Nyamasheke Hills Natural - zrnková káva",
         [("Rwanda", "natural", "filter", [(250, 16.0), (500, 30.0), (1000, 60.0)]),
          ("Rwanda", "natural", "espresso", [(250, 16.0), (500, 30.0), (1000, 60.0)])]),
        ("roast_options_dark", "frisna-kava", "Zmes arabík Kaľamárka",
         [("Blend", None, "espresso", [(100, 3.9), (1000, 29.9), (500, 16.7), (250, 9.3)])]),
        # The shop files it under both "Pre espresso" and "Pre filter".
        ("category_both_roasts", "oucafe", "Tanzania Tanga",
         [("Tanzania", None, "filter", [(250, 10.0), (500, 18.9), (1000, 35.8)]),
          ("Tanzania", None, "espresso", [(250, 10.0), (500, 18.9), (1000, 35.8)])]),
        ("roast_recommended", "two-hands", "Brazil Doce Diamntina",
         [("Brazil", "natural", "espresso", [(200, 10.5), (500, 20.0), (1000, 32.0)])]),
        # Advice in a sentence that names espresso first, then filter.
        ("roast_advised", "casa-del-caffe", "Bolívia BIO",
         [("Bolivia", None, "espresso", [(1000, 39.9), (500, 21.9), (250, 11.9)])]),
        # Sold once for automatic and once for espresso machines, at the same prices.
        ("roast_automat", "diamonds-roastery", "Guatemala Molino - zrnková káva",
         [("Guatemala", "washed", "espresso", [(250, 10.0), (500, 20.0), (1000, 38.0)] * 2)]),
        ("webnode", "barista-coffee-roasters", "Rwanda Fugi",
         [("Rwanda", "washed", roast, [(250, 11.0), (500, 21.0), (1000, 33.0)]) for roast in ("filter", "espresso")]),
        ("woocommerce_roast_and_size_in_one", "quickborn-roastery", "Burundi",
         [("Burundi", "washed", roast, [(250, 17.0), (1000, 61.0)]) for roast in ("filter", "espresso")]),
        # Shopify options like "Filter 250g" and "Espresso 250g".
        ("shopify_roast_and_size_in_one", "coffia", "Rwanda Mushonyi NATURAL - výberová káva",
         [("Rwanda", "natural", roast, [(250, 14.5), (500, 26.0), (1000, 50.0)]) for roast in ("filter", "espresso")]),
        # The last three are roasted for automatic machines, one at its own price.
        ("json_ld_roasts", "valeria-coffee", "KOLUMBIA - BLACK CONDOR",
         [("Colombia", "washed", "filter", [(500, 24.0), (250, 12.5), (1000, 46.0)]),
          ("Colombia", "washed", "espresso", [(250, 12.5), (500, 24.0), (1000, 46.0), (250, 12.0), (1000, 46.0), (500, 24.0)])]),
        # "Číselná veľkosť - 1" / "Jednotka (špecificky) - kilogramov" is the size.
        ("numeric_size", "more-kavy", "House Blend", [("Blend", "natural", "espresso", [(1000, 28.0)])]),
        ("selectors_black", "black", "blend • juicy pussy", [("Blend", None, "filter", [(200, 13.5)])]),
        ("selectors_idylika", "idylika", "Mozaika 100%", [("Blend", None, "espresso", [(200, 7.9)])]),
        # on sale: the old price stands beside the new one
        ("selectors_kavoholik", "kavoholik", "Kolumbia, Quebraditas, Gesha, Washed",
         [("Colombia", "washed", "filter", [(200, 16.68)])]),
        # the browser clicked both sizes and noted their prices
        ("clicked_sizes", "kavoholik", "espresso káva Jánošík, A/R, zmes 90/10",
         [("Blend", None, "espresso", [(250, 10.84), (1000, 34.99)])]),
        ("selectors_karma", "karma-coffee", "FUNKY FILTER",
         [("Colombia", "natural", "filter", [(250, 14.0)]), ("Colombia", "natural", "espresso", [(250, 14.0)])]),
    ],
)
def test_reads_every_fact_from_a_real_page(fixture, slug, name, expected):
    reading = read((FIXTURES / f"{fixture}.html").read_text(), selectors=SELECTORS[slug])
    assert (reading.outcome, reading.name, reading.gaps) == (rules.COFFEE, name, [])
    assert facts(reading) == expected
    for entry in reading.entries:
        storage.validate_entry(entry)


def test_idylika_sale_price_is_a_gap_not_the_old_price():
    html = (FIXTURES / "selectors_idylika.html").read_text()
    on_sale = html.replace("7,90&nbsp;&euro;", "<del>7,90 €</del> 6,90 €", 1)
    assert on_sale != html
    assert read(on_sale, selectors=SELECTORS["idylika"]).entries == []


@pytest.mark.parametrize(
    "fixture, gap",
    [
        ("roast_not_stated", "roast_type"),  # "Praženie: Medium" is a degree, not a roast type
        ("conflicting_origin", "origin"),  # named Kolumbia, origin row says Mexiko
    ],
)
def test_flags_what_a_real_page_does_not_settle(fixture, gap):
    reading = read((FIXTURES / f"{fixture}.html").read_text())
    assert (reading.outcome, reading.gaps) == (rules.COFFEE, [gap])
    assert all(e["status"] == "incomplete" for e in reading.entries)


@pytest.mark.parametrize(
    "body, roast_type",
    [
        ("<h3>Ako ju pripraviť</h3><p>Najlepšie vynikne ako espresso alebo v moke. V prekvapkávači je jemnejšia.</p>", "espresso"),
        ("<p><b>Odporúčaná príprava:</b> Skvelá je na V60 a Chemex, no chutí aj ako espresso.</p>", "filter"),
        ("<p>Dostupná v mletiach pre rôzne spôsoby prípravy, od espressa po filtrovanú kávu.</p>", None),
        ("<p>Odporúčaná príprava: podľa chuti.</p>" + "<p>Kávu balíme do vreciek s ventilom.</p>" * 4 + "<p>Mletá espresso</p>", None),
    ],
)
def test_the_first_method_in_labelled_advice_is_the_roast(body, roast_type):
    assert [e["roast_type"] for e in read(page(body)).entries] == [roast_type]


def test_shoptet_category_page_is_not_a_coffee():
    assert read((FIXTURES / "shoptet_category.html").read_text()).outcome == rules.NOT_COFFEE


def test_product_without_any_sign_of_coffee_is_unclear():
    reading = read(page("<p>Čierna bunda</p>", name="Zimná bunda"))
    assert (reading.outcome, reading.gaps) == (rules.UNCLEAR, ["is_coffee"])


def test_coffee_without_a_price_is_unclear_not_dropped():
    html = page("<p>Praženie: espresso</p>").replace("product:price:amount", "og:type").replace('"10.00"', '"product"')
    reading = read(html)
    assert (reading.outcome, reading.gaps) == (rules.UNCLEAR, ["price"])


def test_page_that_sells_nothing_is_not_a_coffee():
    assert read("<html><title>Káva v Brazílii</title><h1>Káva v Brazílii</h1></html>").outcome == rules.NOT_COFFEE


def test_several_sizes_with_one_price_flag_the_weight():
    reading = read(page("<p>Praženie: espresso</p><p>Balenie: 250 g / 1 kg</p>"))
    assert reading.gaps == ["weight_g"]


def test_a_weight_without_a_label_is_not_the_bag():
    reading = read(page("<p>Praženie: espresso</p><p>Doručenie do</p><p>15 kg</p>"))
    assert reading.gaps == ["weight_g"]


@pytest.mark.parametrize("price, weight", [("13.90", "15 kg"), ("90.00", "100 g")])
def test_an_impossible_price_per_100g_is_flagged_not_published(price, weight):
    reading = read(page(f"<p>Praženie: espresso</p><p>Hmotnosť: {weight}</p>", price=price))
    assert (reading.outcome, reading.gaps, reading.entries) == (rules.UNCLEAR, ["implausible_price"], [])


@pytest.mark.parametrize("name", ["origami filtre M 100ks", "2hands cap", "Čiapka čierna", "Tote bag"])
def test_merchandise_is_not_coffee(name):
    assert read(page("<p>x</p>", name=name)).outcome == rules.NOT_COFFEE


@pytest.mark.parametrize("name", ["Capucas Honduras", "Káva na filter", "Cape Town blend", "Fellowship blend"])
def test_coffees_with_similar_words_stay(name):
    assert normalize.is_coffee(name)


def test_a_set_never_takes_one_bags_weight():
    reading = read(page("<p>Praženie: espresso</p><p>Balenie: 1000 g</p>", name="Trio Kolumbia"))
    assert reading.gaps == ["weight_g"]


def test_brand_name_with_grams_is_not_a_weight():
    reading = read(page("<p>Praženie: espresso</p><p>Balenie: 250g</p>", name="9 Grams Coffee Colombia"))
    assert facts(reading) == [("Colombia", None, "espresso", [(250, 10.0)])]


def test_facts_of_related_products_are_ignored():
    related = "<section><h2>Mohlo by sa vám páčiť</h2><p>Krajina pôvodu: Keňa</p><p>Praženie: filter</p></section>"
    reading = read(page(f"<p>Krajina: Kolumbia</p><p>Balenie: 250 g</p>{related}", name="Dobré ráno"))
    assert reading.entries[0]["origin"] == "Colombia"
    assert reading.gaps == ["roast_type"]


def test_name_is_the_heading_that_starts_the_title():
    html = page("<h1>90% Arabica 10% Robusta</h1><p>Praženie: espresso</p><p>1 kg</p>", name="GO! Blend")
    html = html.replace("GO! Blend | Shop", "GO! Blend - 90% Arabica 10% Robusta - Shop")
    assert read(html).name == "GO! Blend"


@pytest.mark.parametrize("source", ["heading", "product data", "og:title"])
@pytest.mark.parametrize("written, name", [
    ("India &amp;quot;Bababudangiri&amp;quot;", 'India "Bababudangiri"'),
    ("Kaffa &amp; Co", "Kaffa & Co"),
])
def test_a_name_the_shop_encoded_twice_is_decoded(source, written, name):
    html = {
        "heading": f"<h1>{written}</h1>",
        "product data": "",
        "og:title": f'<meta property="og:title" content="{written} | Shop">',
    }[source]
    product = {"name": written} if source == "product data" else None
    assert rules.find_name(BeautifulSoup(html, "html.parser"), product) == name


def test_origin_can_come_from_the_page_title():
    html = page("<p>ROAST</p><p>Praženie: filter</p><p>Balenie: 200 g</p>", name="EDILBERTO").replace("<title>", "<title>PERU ")
    assert facts(read(html))[0][0] == "Peru"


@pytest.mark.parametrize(
    "value, expected",
    [("Mokré", "washed"), ("naturálne", "natural"), ("plne premytá", "washed"), ("suché a mokré", "other"),
     ("praná káva", "washed"), ("praním", "washed"), ("praná a suché", "other"),
     ("Raisin honey", "honey"), ("80", None)],
)
def test_process_labels(value, expected):
    body = f"<p>Spracovanie:</p><p>{value}</p><p>Praženie: espresso</p><p>Balenie: 250 g</p>"
    assert facts(read(page(body)))[0][1] == expected


def test_process_label_with_a_suffix():
    body = "<p>Spôsob spracovania - metóda</p><p>:</p><p>Natural (suchá)</p><p>Praženie: espresso</p><p>Balenie: 250 g</p>"
    assert facts(read(page(body)))[0][1] == "natural"


def shopify(variants, currency="EUR"):
    meta = f'var meta = {{"product":{{"id":1,"variants":{variants}}},"page":{{}}}};'
    return BeautifulSoup(f'<script>Shopify.currency = {{"active":"{currency}"}};</script><script>{meta}</script>', "lxml")


def test_shopify_tiers_come_from_the_page_itself():
    variants = '[{"price":1450,"public_title":"Filter / 200g"},{"price":2900,"public_title":"500 g / Espresso"},{"price":100,"public_title":null}]'
    assert normalize.extract_shopify_variations(shopify(variants)) == [
        {"weight_g": 200, "price": 14.5, "variant": "Filter"},
        {"weight_g": 500, "price": 29.0, "variant": "Espresso"},
    ]


def test_shopify_option_that_joins_roast_and_size():
    # Coffia's Bombe Abore has no 1 kg espresso. Sedmitchka's bottle is only the pack.
    variants = '[{"price":1600,"public_title":"Filter 250g"},{"price":1700,"public_title":"Espresso 250g"},{"price":5650,"public_title":"Filter 1kg"},{"price":1450,"public_title":"200g bottle"}]'
    assert normalize.extract_shopify_variations(shopify(variants)) == [
        {"weight_g": 250, "price": 16.0, "variant": "Filter"},
        {"weight_g": 250, "price": 17.0, "variant": "Espresso"},
        {"weight_g": 1000, "price": 56.5, "variant": "Filter"},
        {"weight_g": 200, "price": 14.5},
    ]


def test_a_second_roast_of_a_listed_coffee_is_no_news():
    entries = read((FIXTURES / "shopify_roast_and_size_in_one.html").read_text()).entries
    known = {("coffia", "https://shop.test/p", w, "", ""): p for w, p in ((250, 14.5), (500, 26.0), (1000, 50.0))}
    assert len(entries) == 2
    assert storage.build_price_history_rows({"coffia": entries}, TODAY, known) == []


@pytest.mark.parametrize("kind, outcome", [("Čaj", rules.NOT_COFFEE), ("Káva", rules.COFFEE), ("", rules.COFFEE)])
def test_tea_from_a_coffee_country_is_known_by_the_shops_product_type(kind, outcome):
    # Like Spojka's MOLI, a green tea from China.
    meta = '<script>var meta = {"product":{"type":"%s","variants":[]}};</script>' % kind
    assert read(page("<p>Krajina pôvodu: Čína</p><p>Hmotnosť: 100 g</p>", name="Moli", head=meta)).outcome == outcome


def test_shopify_prices_in_another_currency_are_ignored():
    assert normalize.extract_shopify_variations(shopify('[{"price":1450,"public_title":"200g"}]', "USD")) == []


def test_a_page_that_recommends_both_methods_is_flagged():
    body = "<p>Ideálna na espresso. Vhodná na filter.</p><p>Balenie: 250 g</p>"
    # The stated-label rule reads "vhodná na filter" first; plain advice for both settles nothing.
    assert read(page(body.replace("Vhodná", "Odporúčame ju"))).gaps == ["roast_type"]


def test_duplicate_config_key_is_an_error(tmp_path):
    config = tmp_path / "roasters.yaml"
    config.write_text("roasters:\n- name: A\n  slug: a\n  slug: b\n")
    with pytest.raises(yaml.YAMLError, match="slug"):
        storage.load_roasters(config)


async def _fetched(statuses):
    class Crawler:
        async def arun(self, url, config=None):
            code = statuses[int(url)]
            return SimpleNamespace(success=code == 200, html="", error_message=f"HTTP {code}: Unexpected status code")

    urls = [str(i) for i in range(len(statuses))]
    return [url async for url, _ in compare_rules.fetch_pages(Crawler(), urls, discovery.Throttle())]


async def test_comparison_leaves_a_refusing_shop_alone(monkeypatch):
    monkeypatch.setattr(discovery, "POLITENESS_DELAY_SECONDS", 0)
    assert len(await _fetched([503] * 9)) == compare_rules.MAX_REFUSALS
    assert len(await _fetched([404] * 9)) == 9  # dead links, not a refusal


async def test_comparison_survives_a_shop_whose_listing_fails(monkeypatch):
    async def no_listing(*args):
        return None, "failed"

    async def no_hints(*args):
        return {}

    monkeypatch.setattr(discovery, "discover_product_urls", no_listing)
    monkeypatch.setattr(discovery, "discover_roast_type_hints", no_hints)
    assert await compare_rules.read_roaster(None, {"name": "Shop"}, [], TODAY, None, discover=True) == []


def test_comparison_verdicts():
    good = read(page("<p>Praženie: espresso</p><p>Balenie: 250 g</p>"))
    bad = read(page("<p>Balenie: 250 g</p>"))
    stored = [dict(good.entries[0])]
    assert compare_rules.compare_url(stored, good) == ("same", [])
    assert compare_rules.compare_url([dict(stored[0], origin="Kenya")], good) == ("differs", ["origin"])
    assert compare_rules.compare_url(stored, bad) == ("lost", ["roast_type"])
    assert compare_rules.compare_url([{"status": "not_a_product"}], good) == ("gained", [])
    report = compare_rules.build_report({"Shop": [("u1", stored, good), ("u2", stored, bad), ("u3", stored, None), ("u4", [], good)]})
    assert "**1 of 2** (50%)" in report


def _stock_page(*availabilities, all_versions=None):
    offers = [
        {"@type": "Offer", "price": "10.00", **({"availability": f"https://schema.org/{a}"} if a else {})}
        for a in availabilities
    ]
    data = json.dumps({"@type": "Product", "name": "Colombia Huila", "offers": offers})
    options = json.dumps({"quantity_all_versions": all_versions})
    return page(
        f"<div data-product='{options}'></div><p>Praženie: filter</p><p>Hmotnosť: 250 g</p>",
        head=f'<script type="application/ld+json">{data}</script>',
    )


@pytest.mark.parametrize(
    "availabilities, all_versions, expected",
    [
        (["InStock"], None, "in-stock"),
        (["OutOfStock"], None, "out-of-stock"),
        (["PreOrder"], None, "pre-order"),
        ([None], None, None),
        # One size sold out, another on sale.
        (["OutOfStock", "InStock"], None, "in-stock"),
        (["OutOfStock", None], None, None),
        # Alternativ Coffee: the option the page opens on is sold out, others aren't.
        (["OutOfStock"], 125, "in-stock"),
        (["OutOfStock"], 0, "out-of-stock"),
    ],
)
def test_a_coffee_is_sold_out_only_when_every_option_is(availabilities, all_versions, expected):
    reading = read(_stock_page(*availabilities, all_versions=all_versions))
    assert [e["stock_status"] for e in reading.entries] == [expected]


@pytest.mark.parametrize(
    "fixture, expected",
    [
        # Both bags are sold out; the related coffee is "Skladom".
        ("stock_shoptet_sold_out", "out-of-stock"),
        ("stock_shoptet_one_size_left", "in-stock"),
        # Coffeein: "Vypredané" here, "Skladom" at a related coffee.
        ("stock_microdata_sold_out", "out-of-stock"),
        # Kaan: every variation is sold out, the related products are in stock.
        ("stock_woocommerce_sold_out", "out-of-stock"),
        # Kaan: "Na objednávku, doručenie 3 - 7 pracovných dní" is roasted to order, so it can be bought.
        ("stock_woocommerce_to_order", "in-stock"),
        # A single bag without variations, "Nedostupné"; three of the four related products are in stock.
        ("stock_woocommerce_no_options", "out-of-stock"),
        ("upgates", "in-stock"),
        # Each size has its own offer, and there is none for the coffee as a whole.
        ("json_ld_sizes", "in-stock"),
        ("webnode", "in-stock"),
    ],
)
def test_reads_stock_from_a_real_page(fixture, expected):
    reading = read((FIXTURES / f"{fixture}.html").read_text())
    assert reading.entries and {e["stock_status"] for e in reading.entries} == {expected}


# --- sold-out sizes ----------------------------------------------------------


@pytest.mark.parametrize(
    "fixture, packs",
    [
        # 9 Grams Coffee: the 1 kg bag can't be ordered.
        ("stock_shoptet_one_size_left", [(250, 9.0)]),
        ("stock_shoptet_sold_out", [(1000, 59.0), (250, 16.9)]),
        # Spojka Roastery: the 200 g bag is sold out.
        ("stock_shopify_one_size_left", [(500, 46.0), (1000, 90.0)]),
    ],
)
def test_a_sold_out_size_is_left_out_while_another_can_be_bought(fixture, packs):
    for entry in read((FIXTURES / f"{fixture}.html").read_text()).entries:
        assert [(t["weight_g"], t["price"]) for t in entry["packaging"]] == packs


def test_a_shopify_size_stays_when_another_ones_stock_is_unstated():
    # Blue Mondays prints only the selected size's stock, and there the other one was sold out too.
    variants = '[{"id":1,"price":1500,"public_title":"250g"},{"id":2,"price":4400,"public_title":"1kg"}]'
    soup = shopify(variants)
    soup.append(BeautifulSoup('<script>[{"id":1,"title":"250g","available":false}]</script>', "html.parser"))
    assert [t["weight_g"] for t in normalize.buyable_sizes(normalize.extract_shopify_variations(soup))] == [250, 1000]


def test_a_shoptet_placeholder_is_not_a_sold_out_size():
    # Doraz: "Zvoľte variant" carries the code of the first size.
    html = (FIXTURES / "stock_shoptet_one_size_left.html").read_text()
    sold_out = re.search(r'<input data-codeid="(\d+)" data-disable-button="1"[^>]*>', html)
    html = html.replace(sold_out[0], f'<option data-codeid="{sold_out[1]}" data-disable-button="1" value="">Zvoľte variant</option>')
    assert {t["weight_g"] for t in read(html).entries[0]["packaging"]} == {250, 1000}


@pytest.mark.parametrize(
    "in_stock, sizes, stock",
    [
        ((True, True, False, False), [250], "in-stock"),
        ((False, False, False, False), [250, 1000], "out-of-stock"),
        # Only the ground kilo is sold out.
        ((True, True, True, False), [250, 1000], "in-stock"),
        # Not stated.
        ((True, True, None, False), [250, 1000], "in-stock"),
    ],
)
def test_a_size_is_sold_out_only_when_every_grind_is(in_stock, sizes, stock):
    options = [(size, grind) for size in ("250-g", "1000-g") for grind in ("zrnkova", "mleta")]
    variations = json.dumps([
        {"attributes": {"attribute_hmotnost": size, "attribute_mletie": grind}, "display_price": int(size[:-2]) / 20, "is_in_stock": stocked}
        for (size, grind), stocked in zip(options, in_stock, strict=True)
    ])
    form = f"<form class='variations_form' data-product_id='1' data-product_variations='{variations}'></form>"
    html = page(f"<p>Praženie: espresso</p>{form}").replace("<body", '<body class="postid-1"')
    (entry,) = read(html).entries
    assert sorted({t["weight_g"] for t in entry["packaging"]}) == sizes
    assert entry["stock_status"] == stock


def test_a_size_back_in_stock_writes_no_price_row():
    known = {("s", "https://shop.test/p", w, "", ""): p for w, p in ((250, 9.0), (1000, 19.9))}
    entry = {"url": "https://shop.test/p", "status": "ok", "packaging": [{"weight_g": 250, "price": 9.0}]}
    assert storage.build_price_history_rows({"s": [entry]}, TODAY, known) == []
    entry["packaging"].append({"weight_g": 1000, "price": 19.9})
    assert storage.build_price_history_rows({"s": [entry]}, TODAY, known) == []


# --- sale prices -------------------------------------------------------------


@pytest.mark.parametrize(
    "fixture, packs",
    [
        # Incuple: 12 € in the JSON-LD, 9.60 € beside the coffee.
        ("sale_woocommerce", [(200, 9.6)]),
        # Fabbrica Café: a radio button per size; the page's tag says 9.59 €.
        ("sale_radio_sizes", [(225, 7.0), (450, 16.99)]),
    ],
)
def test_reads_the_sale_price_from_a_real_page(fixture, packs):
    (entry,) = read((FIXTURES / f"{fixture}.html").read_text()).entries
    assert [(t["weight_g"], t["price"]) for t in entry["packaging"]] == packs


def _next_product(old, new):
    return f'<p class="price"><del><span class="amount">{old} €</span></del> <ins><span class="amount">{new} €</span></ins></p>'


@pytest.mark.parametrize(
    "old, new, price",
    [
        # A range.
        ("</ins>", ' – <span class="amount">18,00 €</span></ins>', 12.0),
        # Zlaté Zrnko: the theme's link to the next product, inside the coffee's own block.
        ('<p class="price">', _next_product("12,99", "10,99") + '<p class="price">', 9.6),
        # The same old price and another new one: no telling whose is whose.
        ('<p class="price">', _next_product("12,00", "10,99") + '<p class="price">', 12.0),
        # This coffee isn't on sale, only the next one is.
        (" sale ", " ", 12.0),
    ],
)
def test_only_the_coffees_own_sale_price_counts(old, new, price):
    html = (FIXTURES / "sale_woocommerce.html").read_text()
    assert old in html
    assert read(html.replace(old, new)).entries[0]["packaging"] == [{"weight_g": 200, "price": price}]


@pytest.mark.parametrize("label", ["450 g", "450 g - 17.50€ / 19.00€", "225 g - 17.50€", "XL - 17.50€"])
def test_a_radio_size_without_its_own_price_drops_no_size(label):
    html = "".join(f'<label><input type="radio" name="option[1]">{text}</label>' for text in ("225 g - 9.59€", label + " €"))
    with pytest.raises(ValueError):
        normalize.extract_radio_variations(BeautifulSoup(html, "lxml"))


def test_radio_buttons_without_sizes_are_not_packs():
    html = '<label><input type="radio" name="option[1]">Darčekové balenie + 2.00€</label>'
    assert normalize.extract_radio_variations(BeautifulSoup(html, "lxml")) == []


@pytest.mark.parametrize("with_weights", [True, False])
def test_a_sold_out_option_on_upgates_says_nothing_about_the_others(with_weights):
    html = (FIXTURES / "upgates.html").read_text().replace("schema.org/InStock", "schema.org/OutOfStock")
    if not with_weights:  # options such as "zrnková" and "mletá"
        html = re.sub(r"(<option[^>]*>\w+) \d+g", r"\1", html)
    assert {e["stock_status"] for e in read(html).entries} == {None}


@pytest.mark.parametrize(
    "body_class, block_class, expected",
    [
        ("postid-1", "type-product post-1 instock", "in-stock"),
        ("", "type-product post-1 instock", "in-stock"),
        ("postid-1", "", None),
        # Nothing says whose variations they are.
        ("", "", None),
    ],
)
def test_variations_of_a_related_product_are_not_this_coffees_stock(body_class, block_class, expected):
    related = """<form data-product_id="2" data-product_variations='[{"is_in_stock": false}]'></form>"""
    html = page(f"<p>Praženie: filter</p><p>Hmotnosť: 250 g</p>{related}")
    html = html.replace("<body><main>", f'<body class="{body_class}"><main class="{block_class}">')
    assert [e["stock_status"] for e in read(html).entries] == [expected]


def woocommerce_form(product_id, weight, price):
    options = json.dumps([{"attributes": {"attribute_pa_hmotnost": weight}, "display_price": price}])
    return f"<form data-product_id='{product_id}' data-product_variations='{options}'></form>"


OWN_FORM, RELATED_FORM = woocommerce_form(1, "500-g", 18), woocommerce_form(2, "1-kg", 45)


@pytest.mark.parametrize(
    "body_class, before, after, expected",
    [
        # One size, so the coffee has no form of its own.
        ("postid-1", RELATED_FORM, "", (250, 10.0)),
        ("postid-1", "", RELATED_FORM, (250, 10.0)),
        ("postid-1", RELATED_FORM, OWN_FORM, (500, 18.0)),
        ("postid-1", OWN_FORM, RELATED_FORM, (500, 18.0)),
        # Jäger Kaffee's pages carry no id, and their only form is the coffee's. The theme may repeat it.
        ("", "", OWN_FORM, (500, 18.0)),
        ("", OWN_FORM, OWN_FORM, (500, 18.0)),
        # Nothing says which of the two is the coffee's.
        ("", RELATED_FORM, OWN_FORM, (250, 10.0)),
    ],
)
def test_sizes_and_prices_come_from_the_coffees_own_form(body_class, before, after, expected):
    html = page("<p>Praženie: filter</p><p>Hmotnosť: 250 g</p>")
    html = html.replace("<body><main>", f'<body class="{body_class}">{before}<main>').replace("</main>", f"</main>{after}")
    assert [t for *_, tiers in facts(read(html)) for t in tiers] == [expected]


def test_microdata_of_another_product_is_not_this_coffees_stock():
    def offer(value):
        return f'<span itemprop="offers"><link itemprop="availability" href="https://schema.org/{value}"></span>'

    def block(inside):
        return f'<div itemscope itemtype="https://schema.org/Product">{inside}</div>'

    body = "<p>Praženie: filter</p><p>Hmotnosť: 250 g</p>"
    # Beside the coffee's own block, and inside it.
    beside = page(body).replace("<main>", f"{block(offer('OutOfStock'))}<main>")
    inside = page(body).replace("<main>", '<main itemscope itemtype="https://schema.org/Product">')
    inside = inside.replace("</main>", f"{offer('OutOfStock')}{block(offer('InStock'))}</main>")
    assert [read(html).entries[0]["stock_status"] for html in (beside, inside)] == [None, "out-of-stock"]


def test_free_bag_offer_has_no_weight():
    # The size names one bag, the price buys several (Grand Roastery "5+1", Verticcio "3+1 ZDARMA").
    offer = read(page("<p>Hmotnosť: 500 g</p>", name="Colombia Espresso 500g 3+1 ZDARMA", price="67.80"))
    assert offer.gaps == ["weight_g"]
    # A plain share of a blend isn't an offer.
    assert read(page("<p>Hmotnosť: 500 g</p>", name="Colombia Espresso 90+10")).gaps == []


def test_free_bag_offer_whose_options_count_the_bags_has_their_whole_weight():
    # "5+1 (1000g)" is six bags. An option that names only a size may still be one of several bags.
    tiers = [{"weight_g": 1000, "price": 149.5, "variant": "5+1 ( )"}, {"weight_g": 250, "price": 46.0, "variant": "5+1 ( )"}]
    text = "cele balenie obsahuje 6x 1000 alebo 6x 250g kavy"
    assert rules.whole_offers(tiers, text) == [{"weight_g": 6000, "price": 149.5}, {"weight_g": 1500, "price": 46.0}]
    assert rules.whole_offers([tiers[0], {"weight_g": 250, "price": 46.0}], text) == []
    assert rules.whole_offers([dict(tiers[0], variant="1+1+1")], text) == []
    # "2+1 (750g)" can be the weight of all three bags.
    assert rules.whole_offers([{"weight_g": 750, "price": 28.0, "variant": "2+1 ( )"}], "balenie 3x 250g") == []
    assert rules.whole_offers([{"weight_g": 1000, "price": 95.0, "variant": "2+1 ( )"}], "3 x 1 kg")[0]["weight_g"] == 3000
    reading = read((FIXTURES / "upgates_free_bag.html").read_text())
    assert facts(reading) == [("Blend", None, "espresso", [(6000, 149.5), (1500, 46.0)])]


def test_a_blend_takes_its_countries_from_the_fullest_sentence():
    body = "<p>Zmes: robusta z Indie a Indonézie.</p><p>Zmes spája štyri krajiny: Brazília, Kolumbia, India a Indonézia.</p><p>Hmotnosť: 1 kg</p>"
    [entry] = read(page(body, name="Baristocrat espresso")).entries
    assert (entry["origin"], len(entry["blend_origins"])) == ("Blend", 4)
    # Coffeein prints reviews: this one is about other coffees.
    review = "<p>Pred touto zmesou som pil Kubu, Mexiko, Brazíliu a Peru.</p>"
    [entry] = read(page("<p>Zmes tvorí 50 % Brazília a 50 % Kostarika.</p><p>Hmotnosť: 1 kg</p>" + review, name="Moderna espresso")).entries
    assert set(entry["blend_origins"]) == {"Brazil", "Costa Rica"}


def test_a_blend_names_a_country_by_its_adjective():
    # Coffee Veronia
    body = "<p>Espresso Blend vznikol spojením <b>80 % nášho</b> Brasil Blendu s <b>20 % kvalitnej indickej robusty</b>, ktorá dodáva zmesi telo.</p>"
    [entry] = read(page(body, name="Brazília+Espresso Blend SET 2x500g zrnková káva")).entries
    assert (entry["origin"], entry["blend_origins"]) == ("Blend", ["Brazil", "India"])


@pytest.mark.parametrize(
    "sentence, origin",
    [
        ("Jednodruhová 100% arabika z Indie určená pre firmy.", "India"),  # Trip Coffee Roasters
        ("Vyberte si 100 % arabiku z Brazílie alebo 100 % arabiku z Peru.", None),
        ("Espresso zo 100% arabiky z Brazílie, Kolumbie a Etiópie.", None),
        ("Vyrobená zo 100% arabiky z vysoko položených fariem Brazílie a Kolumbie", None),
        # Živá káva prints this under every coffee.
        ("Arabika z afrických hôr sa inak praží ako variety z Brazílie alebo robusty z Vietnamu.", None),
        ("Zmes troch výberových arabík z Brazílie a robusty Kaapi Royale.", None),
    ],
)
def test_origin_of_a_pure_arabica(sentence, origin):
    [entry] = read(page(f"<p>{sentence}</p><p>Hmotnosť: 1 kg</p>", name="OFFICE TIME espresso")).entries
    assert entry["origin"] == origin


# --- issue #388 ---------------------------------------------------------------


@pytest.mark.parametrize(
    "stated, expected",
    [
        ("Premývané", "washed"),
        ("Premyté", "washed"),
        ("Naturálne / Premyté", "other"),
        ("Prírodné / premyté", "other"),
        ("Naturálne", "natural"),
    ],
)
def test_process_words(stated, expected):
    [entry] = read(page(f"<p>Spracovanie: {stated}</p><p>Praženie: filter</p><p>Hmotnosť: 250 g</p>")).entries
    assert entry["process"] == expected


def test_a_wordpress_page_promoting_a_coffee_is_not_a_product():
    html = page("<form class='cart'></form><p>Praženie: filter</p><p>Hmotnosť: 250 g</p>")
    assert read(html).outcome == rules.COFFEE
    assert read(html.replace("<body>", '<body class="page page-id-17358">')).outcome == rules.NOT_COFFEE


def test_a_listing_is_not_a_product_though_its_data_holds_products():
    html = (FIXTURES / "listing_product_group.html").read_text()
    assert read(html).outcome == rules.NOT_COFFEE
    assert read(html.replace("product.group", "product")).outcome == rules.COFFEE


def test_general_advice_about_a_lighter_roast_is_not_this_coffees_roast():
    # Caffé Vivo prints this under every coffee, dark ones and robustas included.
    advice = "<p>Svetlé praženie je vhodnejšie na filter, stredné a tmavé praženie sa viac používa na prípravu espresa.</p><p>Hmotnosť: 250 g</p>"
    [entry] = read(page(advice)).entries
    assert entry["roast_type"] is None
    [entry] = read(page("<p>Káva je vhodná na espresso.</p>" + advice)).entries
    assert entry["roast_type"] == "espresso"


def test_a_set_does_not_take_its_origin_from_the_page_title():
    html = page("<p>Praženie: espresso</p><p>Hmotnosť: 2 kg</p>", name="NAME", price="49.00").replace("<title>NAME", "<title>Káva Brazília, B50, B80")
    assert read(html.replace("NAME", "Office")).entries[0]["origin"] == "Brazil"
    assert all(e["origin"] is None for e in read(html.replace("NAME", "Set espresso Nômad")).entries)


def test_a_set_naming_the_country_of_one_coffee_is_a_blend():
    facts_ = "<p>Praženie: espresso</p>"
    duo = read(page(facts_, name="Bezkofeínové DUO 400g (Fit káva + Decaf Kolumbia)"))
    assert [e["origin"] for e in duo.entries] == ["Blend"]
    # One country for the whole set.
    one = read(page(facts_, name="SET výberových káv z Kolumbie 2x200g"))
    assert [e["origin"] for e in one.entries] == ["Colombia"]


def test_a_category_for_both_roasts_counts_only_when_nothing_else_states_the_roast():
    both = '<span class="posted_in"><a>Pre espresso</a><a>Pre filter</a></span>'

    def roasts(body, listing=None):
        listed = listing and discovery.ListedUnder(listing)
        return [e["roast_type"] for e in read(page(f"{body}<p>Hmotnosť: 250 g</p>"), listed_under=listed).entries]

    assert roasts(both) == ["filter", "espresso"]
    # A listing names one category only, whichever was read last.
    assert roasts(both, listing="filter") == ["filter", "espresso"]
    assert roasts("", listing="filter") == ["filter"]
    assert roasts(f"{both}<p>Praženie: espresso</p>") == ["espresso"]

def test_an_omni_roast_filed_only_under_espresso_is_an_espresso():
    def roasts(body, listed=None):
        return [e["roast_type"] for e in read(page(f"{body}<p>Hmotnosť: 250 g</p>"), listed_under=listed).entries]

    omni = "<p>Stupeň praženia: omni roast</p>"
    only_espresso, espresso = discovery.ListedUnder("espresso", True), discovery.ListedUnder("espresso")
    # Coffee Sheep: Sheepresso is only in the espresso listing, Burundi Rama in both.
    assert roasts(omni, only_espresso) == ["espresso"]
    assert roasts(omni, espresso) == ["filter", "espresso"]
    assert roasts(omni, discovery.ListedUnder("filter", True)) == ["filter", "espresso"]
    assert roasts(omni) == ["filter", "espresso"]
    # A breadcrumb shows one of the categories, so alone it settles nothing (mlsnacava.sk, or a listing that failed).
    assert roasts(omni + '<nav class="breadcrumb"><a>Moderné espresso</a></nav>') == ["filter", "espresso"]
    assert roasts(omni + '<span class="posted_in"><a>Espresso</a><a>Filter</a></span>', only_espresso) == ["filter", "espresso"]
    # Naming both roasts is a recommendation, wherever the coffee is filed. The second is Grand Roastery's.
    for both in ("Praženie: espresso / filter", "Stupeň praženia: Omni - stredne tmavé (Espresso, Filter)", "Praženie: omni, vhodné na filter aj na espresso"):
        assert roasts(f"<p>{both}</p>", only_espresso) == ["filter", "espresso"], both


# --- the visible price (issue #395) ------------------------------------------


def _shown(price):
    return f'<p class="price"><del><span class="amount">99,00 €</span></del><span class="amount">{price},00 €</span></p>'


def _visible_price_page(body, body_class="single-product postid-1"):
    return (
        f'<html><body class="{body_class}">{body}<p>Praženie: filter</p><p>Hmotnosť: 250 g</p></body></html>'
    )


OTHER_CARD = f'<ul class="products"><li class="product type-product post-2"><h3>Keňa</h3>{_shown(45)}</li></ul>'


@pytest.mark.parametrize(
    "body",
    [
        # The name inside the coffee's block, and outside it (Ateliér).
        f'{OTHER_CARD}<div class="product type-product post-1"><h1>Kolumbia Huila</h1>{_shown(18)}</div>',
        f'<h1>Kolumbia Huila</h1>{OTHER_CARD}<div class="product type-product post-1">{_shown(18)}</div>',
        # The card inside the coffee's own block.
        f'<div class="product type-product post-1"><h1>Kolumbia Huila</h1>{OTHER_CARD}{_shown(18)}</div>',
        # No product block around the price (Diamonds).
        f'{OTHER_CARD}<h1>Kolumbia Huila</h1><div class="elementor-widget-woocommerce-product-price">{_shown(18)}</div>',
        # A card without an id, under the heading that marks other products.
        f'<section><h2>Mohlo by sa vám páčiť</h2><div class="product">{_shown(45)}</div></section>'
        f'<div class="product"><h1>Kolumbia Huila</h1>{_shown(18)}</div>',
        # Cards without an id, with no such heading.
        f'<div class="product type-product post-1"><h1>Kolumbia Huila</h1><ul><li class="product">{_shown(45)}</li></ul>{_shown(18)}</div>',
        # Another product's price in microdata.
        f'<li class="product type-product post-2"><span itemprop="price" content="45">45 €</span></li>'
        f'<div class="product type-product post-1"><h1>Kolumbia Huila</h1>{_shown(18)}</div>',
        # An empty box for related products right before the coffee.
        f'<div><h2>Súvisiace produkty</h2></div><div class="product type-product post-1"><h1>Kolumbia Huila</h1>{_shown(18)}</div>',
    ],
)
def test_the_visible_price_is_the_coffees_own(body):
    [entry] = read(_visible_price_page(body)).entries
    assert entry["packaging"] == [{"weight_g": 250, "price": 18.0}]


@pytest.mark.parametrize("card", [OTHER_CARD, f'<div class="product">{_shown(45)}</div>'])
def test_only_another_products_price_is_no_price(card):
    assert read(_visible_price_page(f"<h1>Kolumbia Huila</h1>{card}")).gaps == ["price"]


def test_a_landing_page_uses_the_form_of_the_product_it_shows():
    body = f'<div class="product type-product post-1"><h1>Kolumbia Huila</h1>{RELATED_FORM}{OWN_FORM}<form class="cart"></form></div>'
    [entry] = read(_visible_price_page(body, body_class="page postid-77")).entries
    assert entry["packaging"] == [{"weight_g": 500, "price": 18.0}]


def test_a_later_microdata_price_is_not_taken_for_an_unsure_first_one():
    body = '<h1>Kolumbia Huila</h1><div class="product"><b itemprop="price">18</b></div><div><b itemprop="price">45</b></div>'
    assert read(_visible_price_page(body, body_class="single-product")).gaps == ["price"]


def test_a_card_that_looks_like_the_title_does_not_supply_the_sizes():
    card = f'<div class="product type-product post-2"><h3 class="product_title">Kenya AA</h3>{RELATED_FORM}</div>'
    body = f'{card}<div class="product type-product post-1"><h1 class="product_title">Kolumbia Huila</h1>{OWN_FORM}</div>'
    assert facts(read(_visible_price_page(body)))[0][3] == [(500, 18.0)]


def test_several_forms_without_any_id_settle_nothing():
    forms = "".join(re.sub(r" data-product_id='\d'", "", form) for form in (RELATED_FORM, OWN_FORM))
    body = f'<h1>Kolumbia Huila</h1><form class="cart"></form>{forms}'
    assert read(_visible_price_page(body, body_class="")).gaps == ["price"]


# --- wordings behind flagged coffees (issue #398) ------------------------------


@pytest.mark.parametrize(
    "stated, expected",
    [
        ("Praženie: stredné/espresso", ["espresso"]),  # Café Noir
        ("Stupeň praženia: tmavé (espresso)", ["espresso"]),  # Grand Roastery
        ("Praženie: filter/moderné espresso", ["filter", "espresso"]),  # LOT Roastery
        ("Spôsob prípravy: cappuccino, espresso", ["espresso"]),  # Coffee Veronia
        ("Príprava: vhodná na ristretto, espresso", ["espresso"]),  # Moritz Café
        ("Príprava: cappuccino, Espresso, Filter. Odporúčaná príprava: filtrovaná káva", ["filter"]),  # Stará Bátovka
        ("Káva je pražená na espresso (stredne tmavé)", ["espresso"]),  # Be:Café
        ("Pražíme svetlo predovšetkým na filter.", ["filter"]),  # Red Fawn
        ("Svetlo pražená na filter aj moderné ovocné espresso.", ["filter", "espresso"]),  # Red Fawn
        ("Pražená na filter a espresso.", ["filter", "espresso"]),
        ("Káva nie je pražená na espresso, ale na filter.", [None]),
        ("Pražená a mletá na espresso", [None]),
        ("Pražená káva mletá na filter", [None]),
        # How dark it is, how it can be ground, and a shop praising both kinds of its coffees.
        ("Praženie: stredné", [None]),
        ("Mletá na espresso", [None]),
        ("Kávy pražené na espresso. Iné sú pražené na filter.", [None]),
    ],
)
def test_roasts_in_the_shops_own_words(stated, expected):
    reading = read(page(f"<p>{stated}</p><p>Hmotnosť: 250 g</p>"))
    assert [e["roast_type"] for e in reading.entries] == expected


@pytest.mark.parametrize(
    "stated, expected",
    [
        ("75% Arabica + 25% Robusta", "Blend"),
        ("Vyvážená zmes 60% arabiky a 40% robusty", "Blend"),
        ("arabica 80% , robusta 20%", "Blend"),
        ("V pomere 70% Coffea Arabica a 30% Coffea Canephora", "Blend"),
        ("Espresso zmes 50% COLOMBIA Wuchii Huila a 50% BRAZÍLIA Mogiana", "Blend"),
        ("100% Arabica", None),
        ("100% Arabica, 0% Robusta", None),
        ("100% arabica / 100% robusta na výber", None),
        # Other coffees' mixes: one with its bag size, several, or a cut-off teaser.
        ("Balíček spája tri balenia. Brazília s orieškovým profilom, horká Dominicana a Honduras ponúkajú vyvážené…", None),
        ("RUBY Kafé, Blend (80% Arabica+20% Robusta), 1000g", None),
        ("<p>80% Arabica / 20% Robusta</p><p>50% Arabica / 50% Robusta</p>", None),
    ],
)
def test_a_stated_mix_is_a_blend(stated, expected):
    [entry] = read(page(f"<p>{stated}</p><p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>", name="Krásne ráno")).entries
    assert entry["origin"] == expected


def test_a_stated_country_beats_the_mix():
    body = "<p>Krajina pôvodu: India</p><p>80% Arabica + 20% Robusta</p><p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>"
    assert read(page(body, name="Krásne ráno")).entries[0]["origin"] == "India"


def test_a_webnode_option_without_a_name_gives_no_price():
    html = re.sub(r"<option[^>]*>250g</option>", "", (FIXTURES / "webnode.html").read_text())
    assert normalize.extract_webnode_variations(BeautifulSoup(html, "lxml")) == []


def test_a_webnode_price_in_another_currency_is_not_read():
    html = (FIXTURES / "webnode.html").read_text().replace("€", "Kč")
    assert normalize.extract_webnode_variations(BeautifulSoup(html, "lxml")) == []


@pytest.mark.parametrize("label, expected", [("Alternatívna príprava", None), ("Príprava", "filter")])
def test_a_shop_menu_of_brewing_gear_states_no_roast(label, expected):
    soup = BeautifulSoup(f"<ul><li>{label}</li><li>Aeropress</li></ul>", "lxml")
    assert normalize.extract_stated_roast_type(soup) == expected


@pytest.mark.parametrize(
    "composition, origin, blend_origins",
    [
        ("<p>Zloženie: 50% Brazília Doce</p><p>50% Guatemala La Delicia</p>", "Blend", ["Brazil", "Guatemala"]),
        ("<p>Zloženie: 100% Brazília</p><p>20% zľava na Guatemala</p>", "Brazil", None),
        # Serious Coffee's Brain Blend puts the share last.
        ("<p>Zloženie:</p><p>arabica: Brazília Sul de Minas 70%</p><p>robusta: India Kaapi Royal 30%</p>", "Blend", ["Brazil", "India"]),
        ("<p>Zloženie: Brazília 70%</p><p>India 30%</p>", "Blend", ["Brazil", "India"]),
        ("<p>Zloženie: Brazília 100%</p><p>Guatemala teraz -20%</p>", "Brazil", None),
        ("<p>Zloženie:</p><p>Brazília 100%</p><p>Guatemala teraz -20%</p>", "Brazil", None),
    ],
)
def test_a_composition_goes_on_below_its_label(composition, origin, blend_origins):
    entry = read(page(composition, name="Harmony Espresso 250g")).entries[0]
    assert (entry["origin"], entry.get("blend_origins")) == (origin, blend_origins)


def _webnode(sold_out, label=""):
    """The Webnode fixture with the first `sold_out` of its six options sold out and the shop's own label."""
    html = (FIXTURES / "webnode.html").read_text().replace('<span class="prd-label-c"></span>', f'<span class="prd-label-c">{label}</span>')
    head, variants = html.split('"variants"', 1)
    return f'{head}"variants"' + variants.replace('"out_of_stock": false', '"out_of_stock": true', sold_out)


@pytest.mark.parametrize(
    "sold_out, label, expected",
    [
        (5, "", "in-stock"),
        (6, "", "out-of-stock"),
        # More kávy sells out by label only; its data still says available.
        (0, "vypredané", "out-of-stock"),
        (0, "Posledné kusy na espresso", "in-stock"),
    ],
)
def test_webnode_stock(sold_out, label, expected):
    assert {e["stock_status"] for e in read(_webnode(sold_out, label)).entries} == {expected}


def test_webnode_stock_of_a_coffee_in_one_size():
    html = re.sub(r', "variants": \[.*?\](?=\})', "", _webnode(0), flags=re.S)
    states = [html, html.replace('"out_of_stock": false', '"out_of_stock": true'), html.replace(', "out_of_stock": false', "")]
    assert '"variants"' not in html
    assert [rules.find_stock(BeautifulSoup(h, "lxml"), None, []) for h in states] == ["in-stock", "out-of-stock", None]


# --- issue #563: blends without a country, places without a label, whole sets ---


@pytest.mark.parametrize(
    "name, body, origin",
    [
        ("Odnes ma domov", "<p>Zmes dvoch arabík namiešaná do lahodných chutí čokolády, kakaa a orieškov.</p>", "Blend"),  # Atelier
        ("Káva Barista Prémium", "<p>je zmesou tých najlepších arabík.</p>", "Blend"),  # Barista Cafe
        ("Coffee Veronia Femina", "<p>Zloženie:</p><p>Zmes Arabiky</p>", "Blend"),
        ("Cyklo káva", "<p>Krajina: zmes káv z celého sveta</p>", "Blend"),  # OuCafe
        ("KAFFEBASE", "<p>ZLOŽENIE</p><p>100% ARABICA – ZMES</p>", "Blend"),  # The C Cafe
        ("Bacio di Sole 320g", "<p>Letná zmes kávy Bacio di Sole 320g. Unikátna a harmonická zmes 100% arabík.</p>", "Blend"),  # Doppio
        ("Vittoria – Pražená zrnková káva", "<p>Vittoria je espresso zmes, určená na použitie v pákovom kávovare.</p>", "Blend"),  # Božin
        ("Zrnková káva-Karneval", "<b>Karneval</b><p>je zmes, ktorú tvoria výberové kávy z oblasti Južnej Ameriky a Ázie.</p>", "Blend"),  # Moritz
        ("Edícia Madonna", "<p>90% Arabica</p><p>10% Robusta</p>", "Blend"),  # Jager Kaffee
        # All parts from one country.
        ("Halloween Upír", "<p>Blend brazílskych káv, ktorý má vyváženú chuť s tónmi čokolády a karamelu.</p>", "Brazil"),  # Coffee Veronia
        # One country is named, but not every part's.
        ("Kávostroj", "<p>Zmes troch výberových arabík z Brazílie a robusty Kaapi Royale.</p>", None),  # Riksa káva
        ("Do psej matere", "<p>Do psej matere je blend 70 % exkluzívnej svetlo praženej vietnamskej kávy Lang Biang Lavender.</p>", None),
        ("Kávostroj", "<p>Zmes troch výberových arabík z Brazílie a robusty Kaapi Royale.</p><p>Brazília</p>", None),
        # Not a blend, in a shop's words about another coffee (Simple Coffee) and about this one.
        ("Berry Velvet", "<p>Berry Velvet nie je zmes arabík, ale jednodruhová káva.</p>", None),
        ("Berry Velvet", "<p>Nejde o zmes arabík.</p>", None),
        ("Berry Velvet", "<p>Na rozdiel od bežných blendov nie je Berry Velvet zmes, ktorá by bola horká.</p>", None),
        # Another blend, recommended or named.
        ("Berry Velvet", "<p>Chutila vám naša zmes arabík Večerná? Skúste aj túto.</p>", None),
        ("Berry Velvet", "<p>Skúste aj našu zmes arabík.</p>", None),
        ("Berry Velvet", "<p>Zmes arabík Kaľamárka</p>", None),  # Frišná káva
        ("Berry Velvet", "<p>Zmes výberových káv REBEKA light</p>", None),  # Mlsná káva
        # Varieties of one farm, another coffee's teaser, and one far below.
        ("Berry Velvet", "<p>Berry Velvet je zmes, ktorú tvoria odrody Caturra a Pink Bourbon.</p>", None),
        ("Berry Velvet", "<p>Moja Obľúbená je špeciálny vianočný espresso blend, ktorý spája:</p>", None),  # Alternativ Coffee
        ("Berry Velvet", "<p>Sladká.</p>" * 60 + "<p>Zmes arabík Kaľamárka</p>", None),  # Frišná káva
    ],
)
def test_a_coffee_called_a_blend_without_countries(name, body, origin):
    [entry] = read(page(f"{body}<p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>", name=name)).entries
    assert (entry["origin"], entry.get("blend_origins")) == (origin, None)


@pytest.mark.parametrize(
    "name, body, origin",
    [
        ("BRAYAN ALVEAR - výberová káva", "<p>KOLUMBIA , Huila, Risaralda</p>", "Colombia"),  # Coffia
        ("Bombe Abore G1 - výberová káva", "<p>Sidama Bensa, ETIÓPIA</p>", "Ethiopia"),
        ("LOS CIPRESES - výberová káva", "<p>Finca La Isabel, West Valley, Kostarika</p>", "Costa Rica"),
        ("YUNNAN", "<p>CHINA</p>", "China"),  # LOT Roastery
        ("Whiskey orange aged", "<p>Single origin:</p><p>Nicaragua, 100% Arabica.</p>", "Nicaragua"),  # Idylika
        # A list of coffees, a variety, and one part of a blend.
        ("YUNNAN", "<p>COLOMBIA</p><p>PERU</p>", None),
        ("ATUNKAA", "<p>Odroda:</p><p>Colombia, Castillo</p>", None),
        ("Vianočná káva", "<p>arabiku z Brazílie, Etiópie, Indonézie a Ugandy</p>", None),
        ("Set arabík Nômad", "<p>Etiópia</p>", None),
        # A sentence or a share cut by inline tags.
        ("Tá pravá káva", "<p>Zrná z Brazílie a</p><p>Honduras</p>", None),  # Simple Coffee
        ("Chocolate Cream", "<p>30 %</p><p>El Salvador</p>", None),  # 9 Grams Coffee
        ("Wild Lemonade", "<p>Pitalito x</p><p>Kirinyaga</p>", None),
    ],
)
def test_a_line_that_is_only_a_place_states_the_origin(name, body, origin):
    [entry] = read(page(f"{body}<p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>", name=name)).entries
    assert entry["origin"] == origin


@pytest.mark.parametrize(
    "name, body, weight_g",
    [
        ("Klasik set v krabičke Brazília", "<p>Degustačný set 4 x 100g zrnkovej kávy</p><p>Hmotnosť:</p><p>0.400 kg</p>", 400),  # Frišná káva
        ("Brazília set v krabičke", "<p>Degustačný set 7 x 100g zrnkovej kávy</p><p>Hmotnosť:</p><p>0.800 kg</p>", None),
        ("Výhodný set Guatemala", "<p>Hmotnosť:</p><p>2 x 250g, spolu 500g</p>", 500),  # Triple Five Coffee
        ("Trio Bestseller Guji", "<p>Ethiopia Guji, Moja Obľúbená a Timor Leste Rubi – spolu 3 × 1 kg</p>", 3000),  # Alternativ Coffee
        ("BRASIL Santos 500g 3+1 ZDARMA", "<p>Balenie obsahuje:</p><p>3 x 500g + 500g ZDARMA</p><p>Hmotnosť:</p><p>2kg</p>", 2000),  # Verticcio
        # The count of bags alone can belong to another offer.
        ("Trio Kolumbia", "<p>TRIO obsahuje 3 × 1 kg kávy</p>", None),
    ],
)
def test_a_set_has_a_weight_when_its_bags_add_up_to_the_stated_total(name, body, weight_g):
    [entry] = read(page(f"{body}<p>Praženie: espresso</p>", name=name, price="70.00")).entries
    assert [t["weight_g"] for t in entry["packaging"]] == [weight_g]


def test_a_set_does_not_take_its_countries_from_one_of_its_coffees():
    # Frišná káva's Klasik set
    first = "<p>Espresso zmes Detvianska nátura, praženie tmavé espresso (80% arabiky z Brazílie, 20% robusty z Indie).</p>"
    second = "<p>Costa Rica El Naranjo, 100% arabika, spracovanie washed, praženie moderné espresso</p>"
    total = "<p>4 x 100g</p><p>Hmotnosť: 0.400 kg</p>"
    [entry] = read(page(first + second + total, name="Klasik set v krabičke")).entries
    assert (entry["origin"], entry.get("blend_origins")) == ("Blend", None)
    [entry] = read(page(first + total, name="Klasik set v krabičke")).entries
    assert (entry["origin"], entry["blend_origins"]) == ("Blend", ["Brazil", "India"])


def test_an_offer_table_gives_every_size_once():
    reading = read((FIXTURES / "offer_table.html").read_text())
    assert (reading.outcome, reading.name, reading.gaps) == (rules.COFFEE, "Uganda 1005 Robusta", ["roast_type"])
    # The grind doesn't change the price.
    assert facts(reading) == [("Uganda", None, None, [(250, 3.57), (500, 7.02), (1000, 12.5)])]
    assert not any("variant" in t for t in reading.entries[0]["packaging"])


@pytest.mark.parametrize(
    "fixture, slug, name, gaps, packs",
    [
        # an AggregateOffer with an offer per size
        ("json_ld_offers_aggregate", "fine-coffee", "Espresso Blend II", [], [(250, 7.4), (500, 14.4)]),
        # an offer per size and grind, and the grind doesn't change the price
        ("json_ld_offers_grind", "poetry-coffee", "Colombia Las Petunias", [], [(250, 11.0), (500, 20.0), (1000, 36.0)]),
        ("json_ld_offers", "barcode", "STRADIVARI ZMES", ["roast_type"], [(250, 9.7), (500, 17.4), (1000, 32.9)]),
        # the price beside each size, by the shop's selectors
        ("printed_sizes_labels", "dobra-kava", "Rwanda Shyira", [], [(300, 10.53), (1000, 35.1)]),
        ("printed_sizes", "rye-island-roastery", "Colombia", ["roast_type"], [(200, 20.0), (500, 48.0), (1000, 90.0)]),
    ],
)
def test_reads_every_size_with_its_own_price(fixture, slug, name, gaps, packs):
    reading = read((FIXTURES / f"{fixture}.html").read_text(), selectors=SELECTORS.get(slug))
    assert (reading.outcome, reading.name, reading.gaps) == (rules.COFFEE, name, gaps)
    for entry in reading.entries:
        assert entry["packaging"] == [{"weight_g": w, "price": p} for w, p in packs]


def _offers_page(*offers):
    offers = [{"priceCurrency": "EUR", "name": name, "price": price} for name, price in offers]
    product = json.dumps({"@type": "Product", "name": "Colombia Huila", "offers": offers})
    return page("<p>Krajina: Kolumbia</p>", head=f'<script type="application/ld+json">{product}</script>')


def test_an_offer_keeps_a_roast_and_a_grind_with_its_own_price():
    reading = read(_offers_page(("250g / Filter", 10), ("250g / Espresso", 10), ("1kg / Espresso", 36)))
    assert [(r, p) for _, _, r, p in facts(reading)] == [("filter", [(250, 10.0)]), ("espresso", [(250, 10.0), (1000, 36.0)])]
    [entry] = read(_offers_page(("Colombia Huila 250g / Zrnková", 10), ("Colombia Huila 250g / Mletá", 11), ("Colombia Huila 1kg / Zrnková", 36))).entries
    assert [(t["price"], t.get("variant")) for t in entry["packaging"]] == [(10.0, "Zrnková"), (11.0, "Mletá"), (36.0, None)]


def test_offers_that_do_not_start_with_a_size_are_not_packs():
    # Živá káva's subscription
    reading = read(_offers_page(("India Robusta / 12 mesiacov / 5000g", 1260), ("India Robusta / 12 mesiacov / 4000g", 1008)))
    assert 5000 not in [t["weight_g"] for e in reading.entries for t in e["packaging"]]


@pytest.mark.parametrize(
    "option",
    ["5000g / 12 mesiacov", "1 kg, mesačne", "1 kg / 6 months", "1 kg - predplatné", "1 kg subscription", "250 g x 4", "250g x12", "4 x 250 g", "4× 250 g", "250 g / 4 ks"],
)
def test_a_subscription_or_several_bags_is_not_a_pack(option):
    [entry] = read(_offers_page(("250 g", 10), (option, 40), ("500 g", 19))).entries
    assert entry["packaging"] == [{"weight_g": 250, "price": 10.0}, {"weight_g": 500, "price": 19.0}]


def test_only_subscriptions_leave_no_offer_to_read():
    offers = [{"name": f"{g}g / 12 mesiacov", "price": price} for g, price in ((5000, 1260), (4000, 1008))]
    assert rules.json_ld_offer_tiers({"name": "Permanentka", "offers": offers}) == []


@pytest.mark.parametrize("third", [("1 kg", ""), ("Vzorka", 2)])
def test_an_offer_without_a_price_is_an_error(third):
    # scrape.py then keeps the stored packs and flags the coffee.
    with pytest.raises(ValueError, match=third[0]):
        read(_offers_page(("250 g", 10), ("500 g", 19), third))


@pytest.mark.parametrize("big", ["<label>1 kg</label>", "<label>1 kg <b>36 €</b> <b>40 €</b></label>", "<label>250 g <b>36 €</b></label><label>1 kg <b>36 €</b></label>"])
def test_printed_sizes_that_do_not_pair_with_prices_are_an_error(big):
    with pytest.raises(ValueError, match="don't match"):
        read(page(f"<p>Krajina: Kolumbia</p><label>250 g <b>10 €</b></label>{big}"), selectors={"price": "label b", "weight": "label"})


SIZE_SELECTORS = {"price": "#p", "weight": "#w", "sizes": ".s button"}


def _sizes_page(note):
    buttons = '<div class="s"><button>250 g</button><button>1 kg</button></div><p id="w">250 g</p><b id="p">10 €</b>'
    script = f'<script type="application/json" id="{normalize.CLICKED_SIZES_ID}">{json.dumps(note)}</script>' if note else ""
    return page(f"<p>Krajina: Kolumbia</p>{buttons}{script}")


SMALL, BIG = {"weight": "Cena za 250 g", "price": "10,00 €"}, {"weight": "Cena za 1 kg", "price": "36,00 €"}


def test_every_clicked_size_is_a_pack():
    assert facts(read(_sizes_page([SMALL, BIG]), selectors=SIZE_SELECTORS))[0][3] == [(250, 10.0), (1000, 36.0)]


@pytest.mark.parametrize(
    "note",
    [
        None,
        [SMALL, SMALL],
        [SMALL, dict(BIG, price="")],
        [SMALL, {"weight": "", "price": ""}],  # the shop replaced the whole price block
        [SMALL, dict(BIG, price=SMALL["price"])],  # the price came too late
    ],
)
def test_sizes_that_were_not_all_read_are_an_error(note):
    # scrape.py then keeps the stored packs and flags the coffee.
    with pytest.raises(ValueError, match="2 sizes"):
        read(_sizes_page(note), selectors=SIZE_SELECTORS)


# --- issue #575: weights without a usual label, countries in a sentence, sets of several countries ---


@pytest.mark.parametrize(
    "body, title, weight_g",
    [
        ("<p>Hmotnosť 1 kg</p>", "", 1000),  # Pražiareň Rýdze
        ("<table><tr><th>Objem</th><td>0,200 kg</td></tr></table>", "", 200),  # Simple Coffee
        ("", "Zambia Moni Zambezi – zrnková káva 80 g", 80),  # 9 Grams Coffee
        ("", "Zambia, 250 g alebo 1 kg", None),
        ("", "Zambia, 18 g na espresso", None),
        ("<p>Hmotnosť: 250 g</p>", "Zambia 1 kg", 250),
        ("<p>Hmotnosť 1 kg</p><p>Balenie: 250 g</p>", "", None),
        ("<p>Číselná veľkosť - 200</p><p>Jednotka (špecificky) - gramy</p>", "", 200),  # More kávy
        ("<p>Číselná veľkosť - 200</p><p>Priemerné rozmery</p>", "", None),
    ],
)
def test_weights_without_a_usual_label(body, title, weight_g):
    html = page(f"{body}<p>Praženie: espresso</p>", name="Zambia Zambezi").replace("Zambia Zambezi | Shop", title or "Zambia Zambezi | Shop")
    assert [t["weight_g"] for t in read(html).entries[0]["packaging"]] == [weight_g]


@pytest.mark.parametrize(
    "name, body, origin",
    [
        ("Mammie", "<p>Výberová brazílska 100% arabica bez kofeínu, ktorú sme vytvorili pre tehotné ženy.</p>", "Brazil"),  # Ebenica
        ("Zero", "<p>EBENICA Zero je 100% kolumbijská arabica s plnou chuťou.</p>", "Colombia"),
        ("Siesta", "<p>Precízne vyladená zmes kofeínovej a bezkofeínovej kávy z Kolumbie, ktorá má menej kofeínu.</p>", "Colombia"),
        ("Decaffe", "<p>Pražená káva, 100% arabica – krajina pôvodu Brazíla – odroda Santos.</p>", "Brazil"),  # Toky Caffe
        ("Espresso 100%", "<p>Zmes troch výberových arabík z Brazílie.</p>", "Brazil"),  # Riksa káva
        ("Kávový sen na jeseň", "<p>Región: Apaneca-Ilamatepec</p>", "El Salvador"),  # Atelier
        ("Dominicana odrodová káva", "<p>Oblasť: San José de Ocoa</p>", "Dominican Republic"),  # Pureway
        # A sentence that goes on after an inline tag, a denial, another coffee, and one part of a blend.
        ("Ráno", "<p>Zmes troch výberových arabík z Brazílie <b>a robusty Kaapi Royale.</b></p>", None),
        ("Ráno", "<p>Nie je to 100% brazílska arabica.</p>", None),
        ("Ráno", "<p>Skúste aj našu 100% brazílsku arabicu.</p>", None),
        ("Ráno", "<p>100% brazílska arabica, 250g</p>", None),
        ("Ráno", "<p>Pridali sme 100% brazílsku arabicu a robustu z Indie.</p>", None),
        # One part of a blend, in the same sentence, the next one and the next line.
        ("Ráno", "<p>Základom je 100% brazílska arabica. Doplnená je o indickú robustu.</p>", None),
        ("Ráno", "<p>Základ tvorí 100% kolumbijská arabica, doplnená robustou.</p>", None),
        ("Ráno", "<p>Do zmesi dávame 100% brazílsku arabicu a robustu.</p>", None),
        ("Ráno", "<p>Ráno je 100% brazílska arabica.</p><p>Dopĺňa ju robusta.</p>", None),
        ("Ráno", "<p>Chutí ako 100% kolumbijská arabica.</p>", None),
        ("Ráno", "<p>100% brazílska arabica to nie je.</p>", None),
        ("Ráno", "<p>Majiteľ kedysi pil iba 100% brazílsku arabicu.</p>", None),
        ("Espresso blend", "<p>Základom je 100% brazílska arabika.</p>", "Blend"),  # Coffee Veronia
        ("Ráno", "<p>Káva je 100% brazílska arabica.</p><p>Káva je 100% kolumbijská arabica.</p>", None),
    ],
)
def test_a_country_stated_in_a_sentence(name, body, origin):
    [entry] = read(page(f"{body}<p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>", name=name)).entries
    assert entry["origin"] == origin


@pytest.mark.parametrize(
    "name, body, blend_origins",
    [
        ("Peach Sunset", "<p>Ide o blend v pomere:</p><p>60 %</p><p>Ethiopia Yirgacheffe</p><p>40 %</p><p>Simalem infused peach</p>", None),  # Alternativ Coffee
        ("Harmónia", "<p>Je zmesou našej najpredávanejšej Emílie a kvalitnej bezkofeínovej kávy v pomere 50/50.</p>", None),  # Zlaté Zrnko
        ("Káva pre ocka", "<p>Náš špeciálny blend Markom vo vlastnej edícii pre ocka.</p>", None),  # Casa del Caffe
        ("Darčeková edícia Láska", "<p>Kávová zmes Láska je harmonickým spojením výberových zŕn z Južnej a Strednej Ameriky.</p>", None),
        ("Adam", "<p>Exkluzívna zmes siedmich kvalitných odrôd Arabicy z troch kontinentov.</p>", None),  # Jager Kaffee
        ("Allesandro", "<p>Pôvod: Výber najlepších plantáží z viacerých krajín sveta</p>", None),  # Ahoj Caffe
        ("Vianočná káva", "<p>Spojili sme <b>arabiku z Brazílie, Etiópie, Indonézie a Ugandy</b> a upražili ju.</p>",
         ["Ethiopia", "Brazil", "Indonesia", "Uganda"]),  # Simple Coffee
        ("Harmonelle", "<p>Lokalita</p><p>Honduras, Guatemala, Ethiopia</p>", ["Ethiopia", "Guatemala", "Honduras"]),  # Ebenica
    ],
)
def test_more_ways_to_call_a_coffee_a_blend(name, body, blend_origins):
    [entry] = read(page(f"{body}<p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>", name=name)).entries
    assert (entry["origin"], entry.get("blend_origins")) == ("Blend", blend_origins)


@pytest.mark.parametrize(
    "body",
    [
        "<p>Vyberáme kávy z rôznych krajín a fariem.</p>",  # Kávy sveta
        "<p>Nejde o blend v pomere 50/50.</p>",
        "<p>Ak ide o blend v pomere 50/50, melieme jemnejšie.</p>",
        "<p>Skúste aj zmes z troch kontinentov.</p>",
        "<p>Kávová zmes Láska je harmonickým spojením.</p>",
        "<p>Ide o zmes odrôd Caturra a Typica v pomere 50/50.</p>",
        "<p>Je zmesou odrôd Caturra a Typica v pomere 50/50.</p>",
        "<p>Spojili sme sa s farmármi z Brazílie, Etiópie a Ugandy.</p>",
        "<p>Zmes chutí z rôznych krajín sveta.</p>",
    ],
)
def test_words_about_other_coffees_do_not_make_a_blend(body):
    [entry] = read(page(f"{body}<p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>", name="Ráno")).entries
    assert entry["origin"] is None


def test_a_process_named_after_a_country_is_not_the_origin():
    # Toky Caffe
    body = "<p>Krajina:</p><p>Brazíla, Capricornio.</p><p>Odroda:</p><p>BOUTIQUE process ETHIOPIA.</p>"
    [entry] = read(page(body, name="Boutique Process Ethiopia 250 g")).entries
    assert entry["origin"] == "Brazil"


def test_a_roast_degree_is_not_a_process():
    # 9 Grams Coffee captions: "Washed." / "PROCESSING" / "Medium." / "OMNI ROAST"
    [entry] = read(page("<p>PROCESSING</p><p>Medium.</p><p>Praženie: espresso</p><p>Hmotnosť: 250 g</p>")).entries
    assert entry["process"] is None


def test_a_set_the_buyer_picks_has_no_countries():
    # Čierna Perla: "2x 250g zrnková (100% ARABICA +Cuba alebo Ethiopia)" is one of six options.
    [entry] = read((FIXTURES / "set_the_buyer_picks.html").read_text()).entries
    assert (entry["origin"], entry.get("blend_origins"), entry["status"]) == ("Blend", None, "ok")
    assert [(t["weight_g"], t["price"]) for t in entry["packaging"]] == [(500, 25.0)]


THREE_COFFEES = "<p>Brazília Minas Gerais</p><p>Spracovanie: natural</p><p>Peru Cajamarca</p><p>Spracovanie: washed</p>"


@pytest.mark.parametrize(
    "name, outcome",
    [
        ("Degustačný set káv 3x250g", rules.COFFEE),  # Kavala
        ("Testovacie kilečko 4x250 g", rules.COFFEE),  # Incuple
        # The buyer picks (Simple Coffee), and a set with a grinder and a cup (Zrnco).
        ("Podľa vlastného výberu – 4 x 250 g", rules.UNCLEAR),
        ("Darčeková sada „pomeľ si čerstvo do šálky“", rules.UNCLEAR),
    ],
)
def test_a_set_with_coffees_from_several_countries_is_a_blend(name, outcome):
    reading = read(page(THREE_COFFEES.replace("Spracovanie", "Chuť"), name=name))
    assert reading.outcome == outcome
    assert [(e["origin"], e.get("blend_origins")) for e in reading.entries] == [("Blend", None)] * (outcome == rules.COFFEE)


def test_a_set_takes_no_countries_from_its_locality():
    # Ebenica's Filter Coffee Set, which also has a coffee from "Kolombia".
    body = "<p>Trojica káv z Ugandy, Etiópie a Kolumbie</p><p>Lokalita</p><p>Uganda, Ethiopia, Kolombia</p><p>Praženie: filter</p>"
    [entry] = read(page(body, name="Filter Coffee Set 3x70g")).entries
    assert (entry["origin"], entry.get("blend_origins")) == ("Blend", None)


def test_a_set_has_a_process_only_when_all_its_coffees_share_it():
    [entry] = read(page(THREE_COFFEES, name="Degustačný set káv 3x250g")).entries
    assert entry["process"] is None
    [entry] = read(page(THREE_COFFEES.replace("natural", "washed"), name="Degustačný set káv 3x250g")).entries
    assert entry["process"] == "washed"


@pytest.mark.parametrize(
    "name, body",
    [
        ("Káva Coffee set, 250g", THREE_COFFEES),  # Čierna Perla: with a moka pot, one bag of a coffee the buyer picks
        ("Káva Ráno 2x250g", "<p>Mohli by ste skúsiť:</p><p>Brazília</p><p>Peru</p>"),
    ],
)
def test_countries_on_offer_do_not_make_one_coffee_a_blend(name, body):
    assert read(page(body, name=name)).entries[0]["origin"] is None


@pytest.mark.parametrize(
    "name, title, body, weight_g",
    [
        ("COFFEE SET 1+1, 1x250g + 1x500g", "", "", 750),  # Čierna Perla
        ("COFFEE SET 1+1+1, 1x250g + 1x500g + 1x1000g", "", "", 1750),
        ("COFFEE SET 1x250g + 1x500g + 250g zdarma", "", "", None),
        # The page also shows another set, with a total of its own.
        ("Duo Bestseller", "Duo Bestseller – 2 kg kávy", "<p>2 × 1 kg, spolu 2 kg</p><p>Trio: 3 × 1 kg, spolu 3 kg</p>", 2000),  # Alternativ Coffee
        ("Duo Bestseller", "", "<p>2 × 1 kg, spolu 2 kg</p><p>Trio: 3 × 1 kg, spolu 3 kg</p>", None),
        ("FOUR PACK LEGENDY", "", "<p>Káva – 4 × 1 kg</p><p>V sete dostanete spolu 4 kg kávy</p>", 4000),  # Padmé Roastery
    ],
)
def test_the_weight_of_all_bags_in_a_set(name, title, body, weight_g):
    html = page(f"{body}<p>Praženie: espresso</p>", name=name, price="70.00")
    html = html.replace(f"<title>{name} | Shop", f"<title>{title or name} | Shop")
    [entry] = read(html).entries
    assert [t["weight_g"] for t in entry["packaging"]] == [weight_g]
