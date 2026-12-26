"""Extraction rules, checked against trimmed copies of real shop pages.

Each fixture's expected facts were compared with the page by hand. When a rule
changes to read a new page, add that page here so no other shop breaks unseen.
"""

from pathlib import Path
from types import SimpleNamespace

import pytest

import compare_rules
import rules
import scrape

FIXTURES = Path(__file__).parent / "fixtures"
TODAY = "2026-12-26"
SELECTORS = {r["slug"]: r.get("selectors") for r in scrape.load_roasters()}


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
        ("selectors_black", "black", "blend • juicy pussy", [("Blend", None, "filter", [(200, 13.5)])]),
        ("selectors_karma", "karma-coffee", "FUNKY FILTER",
         [("Colombia", "natural", "filter", [(250, 14.0)]), ("Colombia", "natural", "espresso", [(250, 14.0)])]),
    ],
)
def test_reads_every_fact_from_a_real_page(fixture, slug, name, expected):
    reading = read((FIXTURES / f"{fixture}.html").read_text(), selectors=SELECTORS[slug])
    assert (reading.outcome, reading.name, reading.gaps) == (rules.COFFEE, name, [])
    assert facts(reading) == expected
    for entry in reading.entries:
        scrape.validate_entry(dict(entry, page_hash="x"))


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


def test_shoptet_category_page_is_not_a_coffee():
    assert read((FIXTURES / "shoptet_category.html").read_text()).outcome == rules.NOT_COFFEE


def test_product_without_any_sign_of_coffee_is_unclear():
    reading = read(page("<p>Čierna čiapka</p>", name="Zimná čiapka"))
    assert (reading.outcome, reading.gaps) == (rules.UNCLEAR, ["is_coffee"])


def test_coffee_without_a_price_is_unclear_not_dropped():
    html = page("<p>Praženie: espresso</p>").replace("product:price:amount", "og:type").replace('"10.00"', '"product"')
    reading = read(html)
    assert (reading.outcome, reading.gaps) == (rules.UNCLEAR, ["price"])


def test_page_that_sells_nothing_is_not_a_coffee():
    assert read("<html><title>Káva v Brazílii</title><h1>Káva v Brazílii</h1></html>").outcome == rules.NOT_COFFEE


def test_several_sizes_with_one_price_flag_the_weight():
    reading = read(page("<p>Praženie: espresso</p><p>250 g</p><p>1 kg</p>"))
    assert reading.gaps == ["weight_g"]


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


def test_origin_can_come_from_the_page_title():
    html = page("<p>ROAST</p><p>Praženie: filter</p><p>200 g</p>", name="EDILBERTO").replace("<title>", "<title>PERU ")
    assert facts(read(html))[0][0] == "Peru"


@pytest.mark.parametrize(
    "value, expected",
    [("Mokré", "washed"), ("naturálne", "natural"), ("plne premytá", "washed"), ("suché a mokré", "other"),
     ("Raisin honey", "honey"), ("80", None)],
)
def test_process_labels(value, expected):
    body = f"<p>Spracovanie:</p><p>{value}</p><p>Praženie: espresso</p><p>250 g</p>"
    assert facts(read(page(body)))[0][1] == expected


async def test_shopify_tiers_survive_the_browser_crawlers_json_viewer():
    class Crawler:
        async def arun(self, url, config=None):
            body = '{"variants": [{"title": "200 g / Filter", "price": 1450}]}'
            return SimpleNamespace(success=True, html=f"<html><body><pre>{body}</pre></body></html>")

    tiers = await scrape.extract_shopify_variations(Crawler(), "cdn.shopify.com", "https://shop.test/products/x", [True])
    assert tiers == [{"weight_g": 200, "price": 14.5, "variant": "Filter"}]


def test_comparison_verdicts():
    good = read(page("<p>Praženie: espresso</p><p>250 g</p>"))
    bad = read(page("<p>250 g</p>"))
    stored = [dict(good.entries[0])]
    assert compare_rules.compare_url(stored, good) == ("same", [])
    assert compare_rules.compare_url([dict(stored[0], origin="Kenya")], good) == ("differs", ["origin"])
    assert compare_rules.compare_url(stored, bad) == ("lost", ["roast_type"])
    assert compare_rules.compare_url([{"status": "not_a_product"}], good) == ("gained", [])
    report = compare_rules.build_report({"Shop": [("u1", stored, good), ("u2", stored, bad), ("u3", stored, None)]})
    assert "**1 of 2** (50%)" in report
