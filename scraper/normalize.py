"""Turn what a shop's page says into our own vocabulary.

Shared by rules.py (which finds the facts on a page), discovery.py (which decides
what to visit) and scrape.py (what to keep). Nothing here fetches anything.
"""

import json
import re
import unicodedata
from dataclasses import dataclass, replace
from pathlib import Path

import yaml
from bs4 import BeautifulSoup

COUNTRIES_PATH = Path(__file__).resolve().parent.parent / "data" / "coffee_origins.yaml"

# lxml is a noticeably faster BeautifulSoup parser than the stdlib
# html.parser, which matters now that every product page is only parsed
# once (see issue #27) but that one parse still has to walk a full
# e-commerce page. Not a hard dependency — fall back to html.parser if
# lxml isn't installed in some environment (e.g. a minimal CI image).
try:
    import lxml  # noqa: F401

    HTML_PARSER = "lxml"
except ImportError:
    HTML_PARSER = "html.parser"

# WooCommerce attribute-key substrings roasters use for a coffee's package
# weight ("hmotnosť"/"váha" are plain Slovak for "weight", "balenie" is
# Slovak for "packaging", "balíček" for "package", "gramáž" for "grammage" and
# "veľkosť" for "size"; "weight" covers sites that keep the English
# WooCommerce taxonomy slug untranslated — sites pick whichever taxonomy
# name they set up; ponytail: extend if a roaster uses yet another term).
# A size that isn't a weight (a T-shirt's "XL") doesn't parse and is skipped.
WEIGHT_ATTRIBUTE_KEYWORDS = ("hmotnost", "vaha", "weight", "balenie", "balicek", "gramaz", "velkost")


# Name substrings that flag an item as NOT a coffee (equipment, gift cards,
# subscriptions, accessories). Kept deliberately conservative — each token is
# unambiguous enough that a real single-origin coffee won't contain it. Note we
# intentionally do NOT list "kapsule"/"capsule" (those can be actual coffee).
# Matched diacritic-free at a word start, so inflections are covered.
NON_COFFEE_KEYWORDS = (
    # subscriptions / vouchers / gifts
    "predplatne",
    "subscription",
    "darcekova poukazka",
    "darcekovy poukaz",
    "degustacny balicek",
    "darcekovy balicek",
    "poukaz",
    "gift card",
    "gift voucher",
    "voucher",
    # brewing equipment
    "mlyncek",
    "grinder",
    "kavovar",  # generic "coffee maker/brewer" - catches unbranded machines too
    "french press",
    "aeropress",
    "chemex",
    "dripper",
    "moka kanvica",
    "kanvica",
    "konvica",
    "kettle",
    "kuchynska vaha",
    "timemore",  # scale/grinder brand
    "tamper",
    "tampovacia",
    "hrncek",
    "salka",
    "espresso cup",  # not bare "cup" - collides with "cupping score/notes"
    "s uskom",  # "with a handle" - mug/cup collection descriptor
    "bez uska",  # "without a handle" - same
    "stipec",  # bag clip
    "baristicky kurz",  # barista course - a service, not a product
    "vakuova doza",  # vacuum storage container
    "nadoba nahradna",  # replacement storage container
    "kavolada",  # coffee-flavored chocolate, not beans
    "vino s kavou",  # coffee-infused wine, a bottled drink not beans
    "eureka mignon",
    "bezzera",
    "rocket appartamento",
    "rocket espresso",
    "moccamaster",
    "urnex",
    "podstavec",
    "ponozky",
    "batoh",
    "granola",
    # filters, servers and merchandise the shops sell beside coffee
    "cafec",
    "carafe",
    "cuppingova lyzica",
    "kalita",
    "kniha",
    "nalepiek",
    "siltovka",
    "ciapka",
    "susienky",
    "tote bag",
    "pour over set",
    # consumables / accessories that aren't coffee
    "filtracne papiere",
    "filter papers",
    "papierove filtre",
    "cistiaci",
    "cleaning",
    "odvapnovac",
    "descaler",
    "tricko",
    "triciek",
    "t-shirt",
    "nalepka",
    "sticker",
    # tea / chocolate / other drinks
    "cajik",
    "cajnik",
    "callebaut",
    "cascara",
    "matcha",
    "rooibos",
    "black tea",
    "green tea",
    # unroasted beans
    "neprazen",
    "zelena kava",
    "zelena mleta kava",
    "green coffee",
    "unroasted",
    "natierk",
    "zavaralo",
    "tycink",  # raw bars at Coffee Veronia
    "baby banany",
    "termoska",
    "tyciniek",
    "zrna v horkej cokolade",
    "chocolate milk gastro",
    # equipment brands and services
    "nivona",
    "bialetti",
    "hario",
    "loveramics",
    "comandante c40",
    "latte art workshop",
    "prednask",
    "kurz pripravy",
    # empty gift boxes and tea sets
    "krabica duo pack",
    "krabica four pack",
    "sypanym cajom",
    # used goods / gift sets
    "pouzite",
    "second hand",
    "setkacka",
    # accessories / sundries
    "kaviar",
    "kavica",
)
# Short ones that could start a coffee name: must match the whole word.
NON_COFFEE_WORDS = ("scale", "mug", "vahy", "vaha", "ecm", "tonic", "fellow", "filtre", "cap", "pins", "taska")
# Also tasting notes: non-coffee only when nothing else in the name says coffee.
# Nominative only on purpose — "s čokoládou" / "v čokoláde" is a flavour.
NON_COFFEE_FOOD_WORDS = ("cokolada", "kakao", "caj", "cajova", "cajove", "cajovy", "punc", "sirup")
COFFEE_WORDS = ("kava", "coffee", "espresso", "arabica", "arabika", "robusta", "blend", "zmes", "zrnkova")


def _words_re(words, end=r"(?![a-z0-9])"):
    return re.compile(r"(?<![a-z0-9])(?:%s)%s" % ("|".join(map(re.escape, words)), end))


NON_COFFEE_STEM_RE = _words_re(NON_COFFEE_KEYWORDS, end="")
NON_COFFEE_WORD_RE = _words_re(NON_COFFEE_WORDS)
NON_COFFEE_FOOD_RE = _words_re(NON_COFFEE_FOOD_WORDS)
COFFEE_WORD_RE = _words_re(COFFEE_WORDS)
# "Krabička na 3x 200g kávy" is an empty box. Without the number it can be a set of coffees.
EMPTY_BOX_RE = re.compile(r"(?<![a-z])krabic(?:a|ka)(?: [a-z]+)? na \d")


class _UniqueKeyLoader(yaml.SafeLoader):
    """PyYAML keeps the last of two equal keys without a word; hand-edited config must not."""

    def construct_mapping(self, node, deep=False):
        keys = [self.construct_object(key, deep=True) for key, _ in node.value]
        repeated = {key for key in keys if keys.count(key) > 1}
        if repeated:
            raise yaml.constructor.ConstructorError(None, None, f"duplicate key(s): {sorted(repeated)}", node.start_mark)
        return super().construct_mapping(node, deep)


def strip_diacritics(text):
    """Fold accented characters to their plain ASCII base ("Salvádor" -> "Salvador").

    Product names inconsistently carry stray diacritics (a Slovak site
    styling a borrowed word, or vice versa) that would otherwise break a
    plain substring match against the (also inconsistently accented)
    alias list — comparing both sides post-strip makes matching robust to
    that noise instead of silently missing a country that IS named.
    """
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))


def load_country_aliases(path=COUNTRIES_PATH):
    """Flatten data/coffee_origins.yaml into a {diacritic-free lowercase alias: canonical name} map."""
    data = yaml.load(path.read_text(), _UniqueKeyLoader) or {}
    aliases = {}
    for canonical, alias_list in data.items():
        for alias in alias_list:
            aliases[strip_diacritics(alias.lower())] = canonical
    return aliases


COUNTRY_ALIASES = load_country_aliases()



# Name/raw-origin substrings marking a coffee as a multi-origin blend — these
# genuinely have no single source country, so "Blend" is the honest origin
# rather than a gap to keep chasing. Slovak "zmes"/"zmesi" (blend/blends),
# English "blend"/"mix".
BLEND_KEYWORDS = ("blend", "zmes", "mix")

# "balíček" (package/box) + an explicit "N x" multiplier ("3 x 200g",
# "3x200g") together mark a variety pack of several distinct coffees — no
# single origin to report, same as BLEND_KEYWORDS. "balíček" alone is too
# generic (any packaged coffee could use the word) to treat as a blend
# signal by itself, hence requiring both.
BUNDLE_MULTIPLIER_RE = re.compile(r"\d+\s*x\s*\d")
# "Top3 kávy 600g (Kolumbia, Mária, Rómeo)", "Emília, Brazília, Rómeo 3x200g": a set that lists its coffees.
COFFEE_LIST_RE = re.compile(r"[a-z]+(?: [a-z]+)*(?:, [a-z]+(?: [a-z]+)*){2,}")


def _is_set_of_coffees(lowered_name, aliases=None):
    """Whether the name lists several coffees, of which a country is only one.

    "Kolumbia, Huila, natural 2x250g" is a list too, so the list needs several
    countries or as many items as the name counts. Bags can all hold one coffee,
    so counting those also takes a word for a set and a country that doesn't lead.
    """
    coffees = {int(n) for n in re.findall(r"(\d+) ?kavy?(?![a-z])", lowered_name)}
    says_set = re.search(r"(?<![a-z])(?:set(?![a-z])|balic|krabic)", lowered_name)
    bags = {int(n) for n in re.findall(r"(\d+)\s*x\s*\d", lowered_name)} if says_set else set()
    for match in COFFEE_LIST_RE.finditer(lowered_name):
        items = match[0].split(", ")
        countries = _countries_in(match[0], aliases)
        if len(countries) > 1 or (countries and len(items) in coffees):
            return True
        if countries and len(items) in bags and not _countries_in(items[0], aliases):
            return True
    return False


# San Lucas Tolimán is a town in Guatemala, not Colombia's Tolima. "Havajská" is also a pizza,
# a flavour and a flower, so it counts only before a word for coffee or for the islands.
NOT_THE_PLACE_RE = re.compile(
    r"toliman|\b(?:hawaiian|hawaisk[a-z]*|havajsk[a-z]*)\b(?! (?:kav|arabi[kc]|kona|coffee|ostrov|island))"
)


def _countries_in(lowered, aliases=None):
    """Canonical countries whose alias starts a word in `lowered`, in alias order."""
    aliases = COUNTRY_ALIASES if aliases is None else aliases
    lowered = NOT_THE_PLACE_RE.sub("", lowered)
    return list(
        dict.fromkeys(
            canonical
            for alias, canonical in aliases.items()
            if re.search(r"(?<![a-z0-9])" + re.escape(alias), lowered)
        )
    )


def normalize_origin(raw, name, aliases=None):
    """The canonical English country for a stated origin, "Blend", or None.

    The name is used only when no origin is stated. Text matching no known country
    or blend word gives None, never the raw text: the site's origin filter is a
    fixed list (issue #14). Add a missing country to coffee_origins.yaml.
    """
    lowered_name = strip_diacritics((name or "").lower())
    # A blend that names several countries beats a single stated one.
    if any(k in lowered_name for k in BLEND_KEYWORDS) and len(_countries_in(lowered_name, aliases)) > 1:
        return "Blend"
    # "DUO (Fit káva + Decaf Kolumbia)": the country in the name is only one of the coffees'.
    if re.search(r"\b(?:balicek|set|duo|trio)\b.*[a-z] \+ [a-z]", lowered_name):
        return "Blend"
    if not raw and _is_set_of_coffees(lowered_name, aliases):
        return "Blend"
    lowered = strip_diacritics(raw.lower()) if raw else lowered_name
    countries = _countries_in(lowered, aliases)
    if countries == ["Hawaii"] and any(k in lowered for k in BLEND_KEYWORDS):
        return "Blend"  # "Hawaii Blend" is a name for a mix, not where it grew
    if countries:
        return "Blend" if raw and len(countries) > 1 else countries[0]
    if any(keyword in lowered for keyword in BLEND_KEYWORDS):
        # "Blend" claimed for a coffee named after one country ("RWANDA - Kigali").
        named = _countries_in(lowered_name, aliases)
        if len(named) == 1 and not any(k in lowered_name for k in BLEND_KEYWORDS):
            return named[0]
        return "Blend"
    if not raw and re.search(r"balicek|\bset\b|\bpack\b", lowered) and BUNDLE_MULTIPLIER_RE.search(lowered):
        return "Blend"
    return None


# WooCommerce attribute-key substrings for a coffee's source-country
# attribute ("krajina" + "povod" = Slovak "krajina pôvodu", "country of
# origin"; "origin" covers an untranslated English slug).
ORIGIN_ATTRIBUTE_KEYWORDS = ("krajina", "povod", "origin")


def woocommerce_attribute_text(soup, class_pattern, separator=", "):
    """Visible text of a WooCommerce product-attribute row's value cell, or None.

    WordPress/WooCommerce renders each product attribute as a
    `<tr class="...">` row regardless of theme; `class_pattern` picks which
    attribute row. Shared by the origin/roast-type/weight extractors, which
    only differ in the row they target and what they parse out of its text.

    Takes an already-parsed BeautifulSoup of the product page (see issue
    #27 — a page used to be re-parsed from scratch by every one of these
    extraction helpers; callers now parse once and share the soup).
    """
    row = soup.find("tr", class_=re.compile(class_pattern, re.I))
    if not row:
        return None
    cell = row.find("td")
    if not cell:
        return None
    return cell.get_text(separator)


def extract_woocommerce_origin(soup):
    """Country (or "Blend" for several) from the "Additional information" origin row, else None."""
    text = woocommerce_attribute_text(
        soup, r"attribute_pa_(?:%s)" % "|".join(ORIGIN_ATTRIBUTE_KEYWORDS)
    )
    if text is None:
        return None
    countries = set()
    for part in text.split(","):
        countries.update(_countries_in(strip_diacritics(part.strip().lower()))[:1])
    if not countries:
        return None
    if len(countries) == 1:
        return next(iter(countries))
    return "Blend"


def is_valid_tier(weight_g, price):
    """True when a structured variation tier's weight/price pair is usable.

    Shared guard for the WooCommerce/Shopify/Shoptet variation extractors: a
    tier needs a known weight and a positive numeric price (bool is excluded
    explicitly — it's an int subclass, so `True` would otherwise pass as 1).
    """
    return (
        weight_g is not None
        and not isinstance(price, bool)
        and isinstance(price, (int, float))
        and price > 0
    )


def woocommerce_variations(form):
    """Records of a WooCommerce form's `data-product_variations` JSON, one per option."""
    try:
        variations = json.loads(form["data-product_variations"]) if form else []
    except (ValueError, TypeError):
        return []
    # "false" when there are too many to embed.
    return [v for v in variations if isinstance(v, dict)] if isinstance(variations, list) else []


def _mark_sold_out(tiers, options):
    """The tiers, with `sold_out` on those of a size whose every option is sold out. `options`: (weight_g, sold out) of each."""
    buyable = {weight_g for weight_g, sold_out in options if not sold_out}
    for tier in tiers:
        if tier["weight_g"] not in buyable:
            tier["sold_out"] = True
    return tiers


def buyable_sizes(tiers):
    """The tiers without sold-out sizes, or all of them when none can be bought: then the whole coffee is sold out."""
    return [tier for tier in tiers if not tier.pop("sold_out", False)] or tiers


def _woocommerce_price(variation):
    """What an option costs: the sale price it shows, where `display_price` can still hold the crossed-out one."""
    shown = str(variation.get("price_html") or "")
    amounts = BeautifulSoup(shown, HTML_PARSER).select(".price ins .amount") if "<ins" in shown else []
    sale = {normalize_price(amount.get_text(" ", strip=True)) for amount in amounts} - {None}
    return sale.pop() if len(sale) == 1 else variation.get("display_price")


def _without_weight(text):
    return " ".join(re.sub(r"\d+(?:[.,]\d+)?\s*k?g\b", " ", text, flags=re.I).split())


def extract_woocommerce_variations(form):
    """Tiers from the options in a WooCommerce product's own order form (None when it has none).

    The visible price is only the selected variant's; the embedded data has them all.
    Returns [{"weight_g", "price", "variant"}], `variant` only when there is a second
    axis such as grind, deduped by (weight_g, variant).
    """
    tiers, options = [], []
    seen_tiers = set()
    for variation in woocommerce_variations(form):
        # Any malformed nested field here (non-dict attributes, a non-string
        # weight slug, ...) makes this one variation unusable — skip it
        # rather than adding another narrow isinstance check per field; this
        # closes the whole class of untyped-nested-JSON crashes at once.
        try:
            attributes = variation.get("attributes") or {}
            weight_slug = next(
                (
                    v
                    for k, v in attributes.items()
                    if any(keyword in k.lower() for keyword in WEIGHT_ATTRIBUTE_KEYWORDS)
                ),
                None,
            )
            # One attribute for everything ("prazena-na-espresso-250g"), under a name that doesn't say size.
            joined = None
            if weight_slug is None and len(attributes) == 1:
                weight_slug = joined = next(iter(attributes.values()))
            weight_text = (weight_slug or "").replace("-", " ")
            # "gramaz" options can be bare numbers ("250"), which are grams.
            if weight_text.isdigit() and any("gramaz" in k.lower() for k in attributes):
                weight_text += " g"
            weight_g = parse_weight(weight_text)
            # Any other attribute value (the weight one already consumed
            # above) is the second variant axis, if the page has one — e.g.
            # a grind/type attribute alongside the weight one.
            variant_label = next(
                (
                    v.replace("-", " ").strip()
                    for k, v in attributes.items()
                    if isinstance(v, str)
                    and v != weight_slug
                    and not any(keyword in k.lower() for keyword in WEIGHT_ATTRIBUTE_KEYWORDS)
                ),
                None,
            )
            labels = [variant_label]
            # The roast axis beats any other (grind) as the variant; "" means
            # WooCommerce "any", so every option of its <select> is on sale.
            roast_key = next((k for k in attributes if "prazeni" in k.lower()), None)
            if roast_key:
                values = [attributes[roast_key]]
                select = form.find("select", attrs={"name": roast_key})
                if values == [""] and select:
                    values = [o["value"] for o in select.find_all("option") if o.get("value")]
                labels = [v.replace("-", " ").strip() for v in values if v] or labels
            if joined:
                labels = [_without_weight(label or joined.replace("-", " ")) or None for label in labels]
            price = _woocommerce_price(variation)
        except (AttributeError, TypeError):
            continue
        options.append((weight_g, variation.get("is_in_stock") is False))
        for label in labels:
            tier_key = (weight_g, label)
            if not is_valid_tier(weight_g, price) or tier_key in seen_tiers:
                continue
            seen_tiers.add(tier_key)
            # Net prices plus VAT come out as e.g. 11.500001.
            tier = {"weight_g": weight_g, "price": round(float(price), 2)}
            if label:
                tier["variant"] = label
            tiers.append(tier)
    return _mark_sold_out(tiers, options)


def extract_shoptet_variations(soup):
    """Tiers from a Shoptet product page's `trackingScript` data.

    It holds one record per variant ("Hmotnosť: 500g, Zomlieť kávu?: Zrnková káva")
    and also the related products, so records are matched to this page by the
    add-to-cart form's hidden `productId`. Same result as extract_woocommerce_variations().
    """
    script = soup.find("script", id="trackingScript")
    if not script or not script.has_attr("data-products"):
        return []
    # Related products can have add-to-cart forms too.
    product_id_input = soup.select_one("#product-detail-form input[name=productId]")
    page_product_id = product_id_input.get("value") if product_id_input else None
    if not page_product_id:
        # Can't tell this page's own records apart from related-product ones.
        return []
    try:
        data = json.loads(script["data-products"])
    except (ValueError, TypeError):
        return []
    products = data.get("products") if isinstance(data, dict) else None
    if not isinstance(products, dict):
        return []

    # "Zvoľte variant" can't be ordered either and can carry a size's code, but it has no value.
    sold_out = {o["data-codeid"] for o in soup.select('[data-codeid][data-disable-button="1"]') if o.get("value")}
    records = []
    for code, record in products.items():
        if not isinstance(record, dict):
            continue
        if str(record.get("base_id")) != str(page_product_id):
            continue
        try:
            price = float(record.get("value"))
        except (TypeError, ValueError):
            continue
        records.append((str(record.get("variant") or ""), price, code in sold_out))

    tiers, options = [], []
    seen_tiers = set()
    for variant, price, is_sold_out in records:
        weight_g = parse_weight(variant)
        options.append((weight_g, is_sold_out))
        # The weight lives in exactly one comma-segment (e.g. "Hmotnosť:
        # 500g"); any other segment(s) (e.g. "Zomlieť kávu?: Zrnková
        # káva") name a second axis — join them as this tier's label.
        segments = [s.strip() for s in variant.split(",")]
        variant_label = ", ".join(s for s in segments if parse_weight(s) is None) or None
        tier_key = (weight_g, variant_label)
        if not is_valid_tier(weight_g, price) or tier_key in seen_tiers:
            continue
        seen_tiers.add(tier_key)
        tier = {"weight_g": weight_g, "price": price}
        if variant_label:
            tier["variant"] = variant_label
        tiers.append(tier)
    return _mark_sold_out(tiers, options)


def extract_upgates_variations(soup):
    """Parse an Upgates product page's (e.g. sucaroastery.sk) variant prices.

    The page shows only the selected variant's price. The `var upgates = {...}` script has every price but no
    labels; the labels are the `select.variantsObject` options, in the same
    order. That order is the only link between them, so anything that doesn't
    line up (several selects, different counts) returns no tiers.

    Same contract as `extract_shoptet_variations()`.
    """
    select = soup.select("select.variantsObject")
    script = soup.find("script", string=re.compile(r"var upgates = \{"))
    if len(select) != 1 or not script:
        return []
    text = script.string
    try:
        data, _ = json.JSONDecoder().raw_decode(text, text.index("var upgates = ") + len("var upgates = "))
        prices = [float(o["price"]["withVat"]) for o in data["product"]["options"]]
    except (ValueError, KeyError, TypeError):
        return []
    labels = [o.get_text(" ", strip=True) for o in select[0].find_all("option") if o.get("value") != "--"]
    if data.get("currency") != "EUR" or len(labels) != len(prices):
        return []

    tiers = []
    seen_tiers = set()
    for label, price in zip(labels, prices, strict=True):
        weight_g = parse_weight(label)
        variant = _without_weight(label)
        if not is_valid_tier(weight_g, price) or (weight_g, variant) in seen_tiers:
            continue
        seen_tiers.add((weight_g, variant))
        tier = {"weight_g": weight_g, "price": price}
        if variant:
            tier["variant"] = variant
        tiers.append(tier)
    return tiers


def extract_webnode_variations(soup):
    """Tiers of a Webnode product: its block holds every variant's price, the <select>s name the options by id."""
    block = soup.select_one("[data-wnd_product_data]")
    shown = block.select_one(".prd-price") if block else None
    if not shown or "€" not in shown.get_text():
        return []
    options = {o["value"]: o.get_text(" ", strip=True) for o in block.select("select[data-wnd_option_group] option[value]")}
    tiers, seen = [], set()
    try:
        for variant in json.loads(block["data-wnd_product_data"])["variants"]:
            labels = [options[i] for i in variant["option_ids"]]
            weight_g = next((w for label in labels if (w := parse_weight(label))), None)
            name = ", ".join(label for label in labels if parse_weight(label) is None)
            if not is_valid_tier(weight_g, variant.get("price")) or (weight_g, name) in seen:
                continue
            seen.add((weight_g, name))
            tier = {"weight_g": weight_g, "price": round(float(variant["price"]), 2)}
            if name:
                tier["variant"] = name
            tiers.append(tier)
    except (ValueError, KeyError, TypeError):
        return []  # an option without a name: no telling which size a price buys
    return tiers


def merge_same_price_options(tiers):
    """Tiers without an option that doesn't change a size's price, such as the grind. A roast always stays."""
    prices = {}
    for tier in tiers:
        prices.setdefault(tier["weight_g"], set()).add(tier["price"])
    for tier in tiers:
        if len(prices[tier["weight_g"]]) == 1 and not split_roast_variant(tier["variant"]):
            tier["variant"] = ""
    return _deduplicate_packaging(tiers)


def extract_radio_variations(soup):
    """Tiers of an OpenCart shop whose radio buttons print each size's price: "225 g - <del>9.59€</del> 7.00€".

    Raises when one can't be read: storing only some sizes would drop the others.
    """
    labels = [r.find_parent("label") for r in soup.select("label input[type=radio][name^='option[']")]
    labels = [label for label in labels if "€" in label.get_text()]
    tiers = []
    for label in labels:
        text = " ".join(t for t in label.find_all(string=True) if not t.find_parent("del"))
        prices = re.findall(r"(\d+(?:[.,]\d+)?)\s*€", text)
        tier = {"weight_g": parse_weight(text), "price": normalize_price(prices[0]) if len(prices) == 1 else None}
        tiers.append(tier)
    if not any(tier["weight_g"] for tier in tiers):
        return []
    whole = all(is_valid_tier(tier["weight_g"], tier["price"]) for tier in tiers)
    if not whole or len({tier["weight_g"] for tier in tiers}) != len(tiers):
        raise ValueError(f"no single price for each size in {[label.get_text(' ', strip=True) for label in labels]}")
    return tiers


def extract_offer_table_variations(soup):
    """Tiers of a microdata table with an offer per option: "250 g | Celé zrno | 4,75 €" under "Hmotnosť | Mletie | Cena".

    An option that doesn't change the price, such as the grind, isn't a pack of its own. A roast always is.
    """
    first = soup.select_one("tr[itemprop=offers]")
    table = first.find_parent("table") if first else None
    if not table:
        return []
    heads = [th.get_text(" ", strip=True) for th in table.select("th")]
    tiers = []
    for row in table.select("tr[itemprop=offers]"):
        cells = row.find_all("td", recursive=False)
        stated, currency = row.select_one("[itemprop=price]"), row.select_one("[itemprop=priceCurrency]")
        if len(cells) != len(heads) or not stated or not currency or currency.get("content") != "EUR":
            return []
        # The code, the stock and the price are marked up; the options are plain text.
        options = [(h, c.get_text(" ", strip=True)) for h, c in zip(heads, cells, strict=True)
                   if not c.get("itemprop") and not c.select_one("[itemprop]")]
        weight_g = next((w for _, option in options if (w := parse_weight(option))), None)
        price = normalize_price(stated.get("content"))
        if is_valid_tier(weight_g, price):
            label = ", ".join(f"{head}: {option}" for head, option in options if parse_weight(option) is None)
            tiers.append({"weight_g": weight_g, "price": price, "variant": label})
    return merge_same_price_options(tiers)


def extract_printed_sizes(soup, selectors):
    """Tiers of a shop that prints every size with its price: the nodes of `price` and `weight`, paired in page order.

    Raises unless each size has one price: storing only some sizes would drop the others.
    """
    weights, prices = ([n.get_text(" ", strip=True) for n in soup.select(selectors[key])] for key in ("weight", "price"))
    if len({parse_weight(w) for w in weights} - {None}) < 2:
        return []
    tiers = [{"weight_g": parse_weight(w), "price": normalize_price(p)} for w, p in zip(weights, prices, strict=False)]
    whole = len(weights) == len(prices) and all(is_valid_tier(tier["weight_g"], tier["price"]) for tier in tiers)
    if not whole or len({tier["weight_g"] for tier in tiers}) != len(weights):
        raise ValueError(f"sizes {weights} don't match prices {prices}")
    return tiers


CLICKED_SIZES_ID = "scm-clicked-sizes"


def extract_clicked_sizes(soup, size_buttons):
    """Tiers noted by the browser, which clicked every size on the page (see discovery.product_page_config()).

    Raises unless it noted each size once with its price: storing only some sizes would drop the others.
    One price for all of them means the page didn't update.
    """
    buttons = soup.select(size_buttons)
    if len(buttons) < 2:
        return []
    script = soup.find("script", id=CLICKED_SIZES_ID)
    sizes = json.loads(script.string) if script else []
    tiers = [{"weight_g": parse_weight(size["weight"]), "price": normalize_price(size["price"])} for size in sizes]
    whole = all(is_valid_tier(tier["weight_g"], tier["price"]) for tier in tiers)
    if not whole or len({tier["weight_g"] for tier in tiers}) != len(buttons) or len({tier["price"] for tier in tiers}) == 1:
        raise ValueError(f"{len(buttons)} sizes on the page, but clicking them gave {sizes}")
    return tiers


def normalize_price(raw):
    """Parse the first EUR amount out of a raw price string into a float.

    Handles: plain "12,90 €", "od 12,90 €" (from/price ranges — takes the first
    number), thousands separators ("1.234,56 €", "1 234,56 €"), non-breaking
    spaces, and stray surrounding text. Returns None when no number is present.
    Per-kg vs per-package suffixes are ignored — the numeric value shown wins.
    """
    if not raw:
        return None
    # str(): JSON-LD prices are often bare numbers.
    text = str(raw).replace("\xa0", " ").replace(" ", " ")
    # Grab the first number-like token (digits plus internal spaces/.,), which
    # naturally takes the low end of a "12,90 - 15,90" range or "od 12,90".
    match = re.search(r"\d[\d.,\s]*\d|\d", text)
    if not match:
        return None
    token = match.group(0).strip().replace(" ", "")

    if "," in token and "." in token:
        # Whichever separator appears last is the decimal point; the other groups
        # thousands. Covers both "1.234,56" (SK/EU) and "1,234.56" (EN).
        if token.rfind(",") > token.rfind("."):
            token = token.replace(".", "").replace(",", ".")
        else:
            token = token.replace(",", "")
    elif "," in token:
        # Slovak sites use a comma as the decimal separator.
        token = token.replace(",", ".")
    # Only dots (or bare digits): treat the dot as a decimal point as-is.

    try:
        return float(token)
    except ValueError:
        return None


# Checked in this order — most specific first. "pulped natural" must hit the
# honey bucket (mucilage left on during drying) before the plain "natural"
# keyword would otherwise match it; "semi-washed" must hit honey before the
# "washed" keyword matches it.
PROCESS_KEYWORDS = (
    ("anaerobic", ("anaerobic", "anaeróbn", "anaerobn")),
    ("carbonic-maceration", ("carbonic maceration", "karbonick")),
    ("wet-hulled", ("wet-hull", "wet hull", "giling basah")),
    ("honey", ("honey", "medov", "pulped natural", "semi-washed", "semi washed")),
    ("washed", ("washed", "umyt", "premyt", "premýv", "premyv", "mokr", "praná", "prana", "praním", "pranim")),
    ("natural", ("natural", "naturál", "prírodn", "prirodn", "suchá", "sucha", "suché", "suche", "suchý", "suchy", "dry process")),
)


def normalize_process(raw):
    """Bucket free-text processing method into a controlled English vocabulary.

    Returns 'other' for a stated-but-unrecognized method, and None only when
    the site states nothing at all — process is the one field still allowed
    to be null, since many roasters simply don't publish it.
    """
    if not raw:
        return None
    lowered = raw.strip().lower()
    for canonical, keywords in PROCESS_KEYWORDS:
        if any(keyword in lowered for keyword in keywords):
            return canonical
    return "other"


def normalize_roast_type(raw, process_raw=None, name=None, category_hint=None):
    """Bucket roast text into 'filter' / 'espresso' / 'nespresso' / 'drip-bag' / None.

    Tries `raw`, then the process text, then the name. `category_hint`, the roast of
    the shop category listing the product, is the last resort.
    """
    for text in (raw, process_raw, name):
        if not text:
            continue
        lowered = text.strip().lower()
        # Capsules/drip bags first: "nespresso" contains "espresso" as a
        # substring, so the espresso check below would swallow it otherwise.
        # "kapsul"/"capsule" is treated as Nespresso-compatible — specialty
        # roasters on the Slovak market sell Nespresso-format capsules
        # essentially exclusively.
        if (
            "nespresso" in lowered
            or "kapsul" in lowered  # kapsula / kapsule
            or "kapsúl" in lowered
            or "capsule" in lowered
        ):
            return "nespresso"
        # Deliberately not bare "drip" — it also appears in equipment names
        # ("Hario V60 dripper") and fantasy coffee names.
        if any(w in lowered for w in ("drip bag", "dripbag", "drip-bag", "brew bag")):
            return "drip-bag"
        if "espresso" in lowered:
            return "espresso"
        if (
            "filter" in lowered
            or "prekvapk" in lowered
            or "filtrovan" in lowered
            or "zalievan" in lowered  # pour-over ("zaliať" = to pour)
            or "kvapkov" in lowered  # drip
        ):
            return "filter"
    if category_hint in ("filter", "espresso", "nespresso", "drip-bag"):
        return category_hint
    return None


# WooCommerce attribute-key substring for a coffee's recommended preparation
# method ("odporúčaný spôsob prípravy") — deliberately NOT "prazenia" alone,
# which also matches the unrelated "stupeň praženia" (roast degree: light/
# medium/dark) attribute.
ROAST_TYPE_ATTRIBUTE_KEYWORD = "sposob-pripravy"


def extract_woocommerce_roast_type(soup):
    """Roast type from the "recommended preparation method" attribute row, or None."""
    return normalize_roast_type(
        woocommerce_attribute_text(soup, r"attribute_pa_[a-z-]*" + ROAST_TYPE_ATTRIBUTE_KEYWORD)
    )


# A label followed directly by a preparation method; grind selectors
# ("Mletie", "Mletá na filter") carry no listed label.
STATED_ROAST_RE = re.compile(
    r"(?<![a-z])(?:(?P<roast>(?:profil|stupen) prazenia|praze?nie)|kava vhodna na|vhodna na|vhodna priprava|"
    # "Alternatívna príprava" followed by "Aeropress" is a shop menu.
    r"odporucana priprava|sposob pripravy|(?<!alternativna )priprava|pouzitie)"
    r"\s*[:\-–]?\s*(?:vyberte moznost\s*)?(?:automaticky kavovar\s+)?(?:(?:na|pre)\s+)?(?:(?:moderne|tradicne)\s+)?(?:v style\s+)?"
    # "stredné/espresso", "tmavé (espresso)": the degree, then the roast.
    r"(?:(?:stredne\s+)?(?:tmave|svetle|stredne)\s*[/(]\s*)?(?:(?:moderne|tradicne)\s+)?"
    r"(?P<method>espresso|cappuccino|ristretto|moka|mokka|kotogo|pakovy|filter|filtrovan|v60|chemex|aeropress|zalievan|prekvapk|omni)"
    r"(?P<both>\s*(?:[/,·|+&]|alebo|aj|a)\s*(?:(?:moderne|tradicne)\s+)?(?:espresso|filter))?"
)
OMNI_RE = re.compile(r"(?<![a-z])omni(?:\b|[ -]?roast)", re.I)


def extract_stated_roast_type(soup):
    """Roast type the roaster states: a label in the page text, or the WooCommerce attribute row.

    Returns "omni" when the first roast label says omni or names both roasts;
    normalize_products() lists such a coffee under filter and espresso.
    """
    text = " ".join(strip_diacritics(soup.get_text(" ")).lower().split())
    matches = list(STATED_ROAST_RE.finditer(text))
    # First roast label only: later ones can belong to related products.
    roast = next((m for m in matches if m["roast"]), None)
    if roast and (roast["method"] == "omni" or (roast["both"] and roast["method"] in ("espresso", "filter"))):
        return "omni"
    roast_type = extract_woocommerce_roast_type(soup)
    if roast_type:
        return roast_type
    # A list that starts with a drink ("cappuccino, Espresso, Filter") counts only when no brewing method is named first elsewhere.
    for match in sorted(matches, key=lambda m: m["method"] in ("cappuccino", "ristretto")):
        method = match["method"]
        if method != "omni":
            return "espresso" if method in ("espresso", "cappuccino", "ristretto", "moka", "mokka", "kotogo", "pakovy") else "filter"
    return None


def extract_woocommerce_weight(soup):
    """Parse a WooCommerce product's built-in core "Weight" shipping field.

    Unlike the origin/roast-type attributes (custom taxonomies, so their
    slug varies per roaster's setup), WooCommerce's core Weight field
    always renders with the exact class
    `woocommerce-product-attributes-item--weight` regardless of roaster —
    a fixed convention, not a naming choice. Verified against a real page
    (a "5x12g single serve" product whose own core Weight field reads
    "0,06 kg" = 60g, matching exactly).

    Takes an already-parsed BeautifulSoup of the product page (see issue
    #27 — a page used to be re-parsed from scratch by every one of these
    extraction helpers; callers now parse once and share the soup).

    Only meaningful as a single-tier fallback: a multi-tier variable
    product doesn't have one overall weight, so the caller should only use
    this when there's exactly one packaging tier missing its weight.
    Returns grams, or None if the field is absent or unparseable.
    """
    # separator="" so a value split across inline tags ("0,06 <span>kg</span>")
    # still reads as one contiguous "0,06 kg" token for parse_weight.
    return parse_weight(
        woocommerce_attribute_text(soup, r"woocommerce-product-attributes-item--weight\b", separator="")
    )


MULTIPACK_RE = re.compile(r"(?<![\w.,])(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|gr|g(?:ram(?:ov|y)?)?)\b", re.I)


def parse_multipack(text):
    """(pack count, grams per pack) for "3 x 200g"-style text, else None."""
    match = MULTIPACK_RE.search((text or "").replace("\xa0", " "))
    if not match:
        return None
    grams = float(match.group(2).replace(",", ".")) * (1000 if match.group(3).lower() == "kg" else 1)
    return int(match.group(1)), int(round(grams))


def parse_weight(text):
    """Extract a package weight in grams from free text (usually the product name).

    Understands "250 g", "250g", "1 kg", "0,25 kg", "1000 g", "1,5kg". Returns an
    int number of grams, or None when no weight is stated. Prefers an explicit
    gram figure when both a gram and kg token are present.
    """
    if not text:
        return None
    multipack = parse_multipack(text)
    if multipack:
        return multipack[0] * multipack[1]
    normalized = text.replace("\xa0", " ").replace(" ", " ").lower()

    grams_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:g|gr|gram(?:ov|s)?)\b", normalized)
    if grams_match:
        value = float(grams_match.group(1).replace(",", "."))
        return int(round(value))

    kg_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:kg|kilo(?:gram)?(?:ov|s)?)\b", normalized)
    if kg_match:
        value = float(kg_match.group(1).replace(",", ".")) * 1000
        return int(round(value))

    return None



def is_coffee(name):
    """Heuristic: True unless the name clearly names non-coffee (gear/gift/subscription).

    Conservative by design — a false negative (dropping a real coffee) is worse
    than letting an odd accessory through, so only unambiguous keywords match.
    """
    if not name:
        return True
    lowered = strip_diacritics(name.replace("\xa0", " ").lower())
    if NON_COFFEE_STEM_RE.search(lowered) or NON_COFFEE_WORD_RE.search(lowered) or EMPTY_BOX_RE.search(lowered):
        return False
    if NON_COFFEE_FOOD_RE.search(lowered):
        return bool(COFFEE_WORD_RE.search(lowered) or _countries_in(lowered))
    return True


def _deduplicate_packaging(packaging: list[dict]) -> list[dict]:
    """Deduplicate packaging tiers: keep one entry per (weight_g, price) pair.

    When multiple tiers share both weight_g AND price (e.g. 250g listed twice
    at 8.90 EUR), keep only the first — they represent the same offering.
    Tiers with different variants (whole bean / ground) are kept separately
    because different (weight, price, variant) triplets are always distinct.
    """
    seen: set[tuple] = set()
    result: list[dict] = []
    for tier in packaging:
        weight = tier.get("weight_g")
        price = tier.get("price")
        variant = tier.get("variant") or ""
        key = (weight, price, variant)
        if key not in seen:
            seen.add(key)
            result.append(tier)
    return result


# A variant that is a roast choice ("Praženie: Moderné espresso", "Nespresso original", "Tmavé espresso",
# "Svetlé (na filter)", "na esspreso moka", "filterroast", "Pražená na filter", "Old School Espresso"), matched diacritic-free.
ROAST_VARIANT_RE = re.compile(
    r"^(?:prazenie[^:]*:)?\s*(?:(?:stredne )?(?:tmave|svetle)\s+)?\(?(?:prazena )?(?:na )?(?:moderne|tradicne|old school)?\s*"
    r"(?P<roast>espresso|esspreso|filter|nespresso|automat)(?:\s*roast)?\b(?:\s+(?:tmave|svetle|original|moka)\b)?\)?"
)


def split_roast_variant(variant):
    """(roast_type, leftover label) when a tier variant names a roast type, else None."""
    match = ROAST_VARIANT_RE.match(strip_diacritics((variant or "").lower()))
    if not match:
        return None
    if match["roast"] == "automat":
        # Espresso for automatic machines; its label stays, because it can have its own price beside the espresso.
        return "espresso", variant
    return match["roast"].replace("esspreso", "espresso"), variant[match.end() :].strip(" -–,/|")


def _name_roast_type(name):
    """'espresso'/'filter' when the name says exactly one of them, else None."""
    lowered = strip_diacritics(name.lower())
    found = [
        roast_type
        for roast_type, pattern in (("espresso", r"(?<![a-z])espresso"), ("filter", r"(?<![a-z])filt(?:er|rova)"))
        if re.search(pattern, lowered)
    ]
    return found[0] if len(found) == 1 else None

SHOPIFY_META_RE = re.compile(r"var meta = (?=\{)")


def shopify_product(soup):
    """The product in the `var meta` script on a Shopify product page, or {}."""
    scripts = (s.string or "" for s in soup.find_all("script"))
    found = next(((s, m) for s in scripts if (m := SHOPIFY_META_RE.search(s))), None)
    try:
        product = json.JSONDecoder().raw_decode(found[0], found[1].end())[0]["product"] if found else {}
    except (ValueError, KeyError, TypeError):
        return {}
    return product if isinstance(product, dict) else {}


def _shopify_available(soup, variant_id):
    """Whether the variant can be bought, from its record the theme prints for the size buttons, or None when unstated."""
    stated = set()
    for script in soup.find_all("script"):
        text = script.string or ""
        for found in re.finditer(rf'\{{"id":{variant_id},', text):
            try:
                stated.add(json.JSONDecoder().raw_decode(text, found.start())[0].get("available"))
            except ValueError:
                continue
    stated -= {None}
    return stated.pop() if len(stated) == 1 else None


def extract_shopify_variations(soup):
    """Tiers of a Shopify product: every variant's title and price in cents."""
    # Shopify can price for the visitor's country; only euros are what a Slovak buyer pays.
    if not any(re.search(r'Shopify\.currency = \{"active":"EUR"', s.string or "") for s in soup.find_all("script")):
        return []
    variants = shopify_product(soup).get("variants")
    if not isinstance(variants, list):
        return []
    # Some themes print only the selected size's record: then nothing tells whether another one can be bought.
    available = [_shopify_available(soup, variant.get("id")) for variant in variants]
    tiers, seen, options = [], set(), []
    for variant, is_available in zip(variants, available, strict=True):
        # "Filter / 200g": one option per axis, in any order.
        parts = [p.strip() for p in str(variant.get("public_title") or "").split(" / ")]
        weight_g = next((w for p in parts if (w := parse_weight(p))), None)
        # "Filter 250g" is one option for both. Other words beside a weight ("200g bottle") only name the pack.
        others = [p if parse_weight(p) is None else _without_weight(p) for p in parts]
        label = ", ".join(o for p, o in zip(parts, others, strict=True) if o and (o == p or split_roast_variant(o))) or None
        price = variant.get("price")
        options.append((weight_g, is_available is False and None not in available))
        if not is_valid_tier(weight_g, price) or (weight_g, label) in seen:
            continue
        seen.add((weight_g, label))
        tier = {"weight_g": weight_g, "price": round(price / 100, 2)}
        if label:
            tier["variant"] = label
        tiers.append(tier)
    return _mark_sold_out(tiers, options)


@dataclass
class Hints:
    """What the page's structure or its category says, next to the raw facts.

    `variation_tiers`: every bag size with its own price, from the shop's embedded data.
    `roast_type`: the roast the page states; a capsule, drip-bag, espresso or filter word in the name beats it.
    `category_roast_type`: the roast of the category listing the coffee, "omni" when the page files it under both; used only when nothing else says.
    `only_espresso`: the page says omni without naming filter, and the shop lists the coffee under espresso and not under filter.
    """

    variation_tiers: list | None = None
    roast_type: str | None = None
    category_roast_type: str | None = None
    only_espresso: bool = False


def _process_in_name(name):
    process = normalize_process(name)
    return None if process == "other" else process


def normalize_product(raw, url, today, hints=None, group_roast_type=None):
    """One products.yaml entry from a page's raw facts, or None if it isn't a coffee with a price.

    A coffee with a missing fact is still returned, as `status: incomplete` with
    `missing_fields`. `group_roast_type` is set when normalize_products() split a page by roast.
    """
    hints = hints or Hints()
    name = (raw or {}).get("name")
    if not name or not is_coffee(name):
        return None

    if hints.variation_tiers:
        packaging = [dict(tier) for tier in hints.variation_tiers]
    else:
        packaging = [
            {"weight_g": parse_weight(tier.get("weight") or "") or None, "price": price}
            for tier in raw.get("packaging") or []
            if (price := normalize_price(tier.get("price")))
        ]
    if not packaging:
        return None

    # "3 x 200g" in the name with a 200 g tier: the price buys all three.
    multipack = parse_multipack(name)
    for tier in packaging:
        if multipack and tier["weight_g"] == multipack[1]:
            tier["weight_g"] = multipack[0] * multipack[1]
        # `variant` is present only when it says something.
        variant = (tier.pop("variant", None) or "").strip()
        if variant:
            tier["variant"] = variant
    packaging = _deduplicate_packaging(packaging)

    name_format = normalize_roast_type(name)
    roast_type = (
        (name_format if name_format in ("nespresso", "drip-bag") else None)
        or group_roast_type
        or _name_roast_type(name)
        or hints.roast_type
        or normalize_roast_type(raw.get("roast_type"), raw.get("process"), name, hints.category_roast_type)
    )
    origin = normalize_origin(raw.get("origin"), name)
    missing = {
        "origin": origin is None,
        "roast_type": roast_type is None,
        "weight_g": any(t["weight_g"] is None for t in packaging),
    }
    missing_fields = [field for field, is_missing in missing.items() if is_missing]
    entry = {
        "name": name,
        "url": url,
        "origin": origin,
        "process": normalize_process(raw.get("process")) or _process_in_name(name),
        "roast_type": roast_type,
        "last_seen": today,
        "packaging": packaging,
        "is_decaffeinated": raw.get("is_decaffeinated"),
        "stock_status": raw.get("stock_status"),
        "status": "incomplete" if missing_fields else "ok",
    }
    if origin == "Blend":
        entry["blend"] = True
        if raw.get("blend_origins"):
            entry["blend_origins"] = raw["blend_origins"]
    if missing_fields:
        entry["missing_fields"] = missing_fields
    return entry


def normalize_products(raw, url, today, hints=None):
    """normalize_product(), once per roast type the page sells.

    Structured tiers split when every tier's variant names a roast type; grind or
    other options don't split. An omni roast is listed under both, unless the shop files it only
    under espresso: there "omni" says how dark it is, not that the shop recommends it for filter.
    """
    hints = hints or Hints()
    if not raw:
        return []
    groups = {}
    for tier in hints.variation_tiers or []:
        split = split_roast_variant(tier.get("variant"))
        if not split:
            groups = {}
            break
        groups.setdefault(split[0], []).append(dict(tier, variant=split[1]))
    omni = normalize_roast_type(raw.get("name")) not in ("nespresso", "drip-bag") and (
        hints.roast_type == "omni"
        or any(OMNI_RE.search(str(raw.get(key) or "")) for key in ("name", "roast_type"))
        or any(OMNI_RE.match(tier.get("variant") or "") for tier in hints.variation_tiers or [])
    )
    if groups:
        results = [
            normalize_product(raw, url, today, replace(hints, variation_tiers=groups[r]), r)
            for r in ("filter", "espresso", "nespresso")
            if r in groups
        ]
    elif omni:
        roasts = ("espresso",) if hints.only_espresso else ("filter", "espresso")
        results = [normalize_product(raw, url, today, hints, r) for r in roasts]
    else:
        results = [normalize_product(raw, url, today, hints)]
        if hints.category_roast_type == "omni" and results[0] and not results[0]["roast_type"]:
            results = [normalize_product(raw, url, today, hints, r) for r in ("filter", "espresso")]
    return [r for r in results if r]
