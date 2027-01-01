"""Read one coffee from a product page with fixed rules, no AI.

`read_page()` finds the facts a page states and hands them to normalize.py's
`normalize_products()`, so vocabularies, roast splitting and validation stay in
one place. A fact the page doesn't state is reported as a gap, never guessed.
See docs/adr/0001-no-ai-in-extraction.md and GLOSSARY.md.
"""

import json
import re
from dataclasses import dataclass, field
from html import unescape
from itertools import pairwise, takewhile

from bs4 import BeautifulSoup

from normalize import (
    OMNI_RE,
    BLEND_KEYWORDS,
    COFFEE_WORD_RE,
    COUNTRY_ALIASES,
    HTML_PARSER,
    Hints,
    _countries_in,
    _name_roast_type,
    _without_weight,
    buyable_sizes,
    extract_clicked_sizes,
    extract_offer_table_variations,
    extract_printed_sizes,
    extract_radio_variations,
    extract_shopify_variations,
    extract_shoptet_variations,
    extract_stated_roast_type,
    extract_upgates_variations,
    extract_webnode_variations,
    extract_woocommerce_origin,
    extract_woocommerce_variations,
    extract_woocommerce_weight,
    is_coffee,
    is_valid_tier,
    merge_same_price_options,
    normalize_origin,
    normalize_price,
    normalize_process,
    normalize_products,
    normalize_roast_type,
    parse_multipack,
    parse_weight,
    shopify_product,
    split_roast_variant,
    strip_diacritics,
    woocommerce_variations,
)

COFFEE, NOT_COFFEE, UNCLEAR = "coffee", "not_a_product", "unclear"

# Labels roasters print beside a value, folded to plain lowercase.
ORIGIN_LABELS = r"krajina(?: povodu)?|povod(?: kavy)?|(?:single )?origin|country(?: of origin)?|zem povodu"
# A region or a composition resolves only through a country alias in it.
ORIGIN_DETAIL_LABELS = r"region|oblast|farmar / oblast|zlozenie(?: blendu| zmesi)?|kava|arabica|arabika|farma"
# "Washed." / "PROCESSING" / "Medium." / "OMNI ROAST": captions below their values, so the next line is the roast.
ROAST_DEGREE_RE = re.compile(r"(?:light|medium|dark)\W*$")
PROCESS_LABELS = r"(?:sposob |metoda )?spracovani[ea](?: kavy)?(?: - metoda)?|process(?:ing)?(?: method)?"
WEIGHT_LABELS = r"hmotnost(?: produktu| balenia| kavy)?|vaha|gramaz|balenie|velkost(?: balenia)?|obsah(?: balenia)?|objem|weight"

# Headings of blocks that show other products.
RELATED_RE = re.compile(
    r"^(?:mohlo by|mozno by|suvisiace|podobne (?:produkty|kavy)|dalsie (?:produkty|kavy)|odporucame (?:tiez|aj|k)|"
    r"odporucane produkty|sesterske|zakaznici (?:tiez|kupili)|k tomuto produktu|naposledy|"
    r"related products|you may also|customers also|recently viewed)"
)
RELATED_CSS = ".related, .upsells, .up-sells, .cross-sells, .products-related, .products-block, .crossselling-products"
# A block holding the description tab is about this coffee, whatever else is in it.
OWN_FACTS_RE = re.compile(r"(?<![a-z])popis(?![a-z])")
BLEND_SENTENCE_RE = re.compile(r"(?<![a-z])(?:blend|zmes|povodov|spaja|spojen|spojili(?! (?:sme )?sa(?![a-z])))")
OMNI_SENTENCE_RE = re.compile(r"praz\w+ (?:\w+ ){0,3}omni")
# "Omni - stredne tmavé (Espresso, Filter)", "vhodné na espresso aj na filter".
BOTH_ROASTS_RE = re.compile(
    r"(?<![a-z])(?:espresso\s*(?:[,/+&|]|a|aj|i|alebo)\s*(?:aj\s+)?(?:(?:na|pre)\s+)?filter"
    r"|filter\s*(?:[,/+&|]|a|aj|i|alebo)\s*(?:aj\s+)?(?:(?:na|pre)\s+)?espresso)(?![a-z])"
)
STOCK_BY_SCHEMA = {"InStock": "in-stock", "LimitedAvailability": "in-stock", "OutOfStock": "out-of-stock",
                   "SoldOut": "out-of-stock", "PreOrder": "pre-order", "BackOrder": "pre-order"}
# WooCommerce also counts a coffee roasted to order ("Na objednávku, doručenie 3 - 7 dní") as in stock.
STOCK_BY_WOOCOMMERCE = {True: "in-stock", False: "out-of-stock",
                        "instock": "in-stock", "onbackorder": "in-stock", "outofstock": "out-of-stock"}
STOCK_BY_WEBNODE = {False: "in-stock", True: "out-of-stock"}
SCHEMA_PRODUCT_RE = re.compile(r"schema\.org/Product$")
DECAF_RE = re.compile(r"(?<![a-z])(?:decaf|bezkofein|bez kofeinu|decaffeinated)")
WEIGHT_TOKEN_RE = re.compile(r"(?<![\w.,])\d+(?:[.,]\d+)?\s*(?:kg|gr|g)\b", re.I)
# Not a country, so normalize_origin() leaves the origin missing.
CONFLICT = "conflicting origins"
# "ideálna voľba pre prípravu espressa": a recommendation in running text.
# Not "svetlé praženie je vhodnejšie na filter": general advice that Caffé Vivo prints under every coffee.
RECOMMENDED_RE = re.compile(
    r"(?:idealn\w+|odporucame ju|odporucame|vhodn(?!ejs)\w+|hodi|volb\w+)\s+(?:\w+\s+){0,2}?(?:na|pre)\s+(?:pripravu\s+)?(espress|filt)"
)
# "Odporúčaná príprava: Skvele vynikne ako espresso, ale aj na filter": advice in a
# sentence. As in a list of methods, the first one named counts.
LABELLED_ADVICE_RE = re.compile(
    r"(?<![a-z])(?:odporucana priprava ?:|ako ju pripravit(?![a-z])).{0,120}?(?<![a-z])"
    r"(?:(?P<espresso>espress|automatick|pakov|moka)|(?P<filter>filt[er]|v60|chemex|aeropress|zalievan|prekvapk))"
)
# "Káva je pražená na espresso", "pražíme svetlo predovšetkým na filter", "svetlo pražená na filter aj moderné ovocné espresso".
# Not "nie je pražená na espresso", nor "pražená a mletá na espresso", which is the grind.
ROASTED_FOR_RE = re.compile(
    r"(?<!nie je )(?<!nie )(?<![a-z])praz(?:en[aeiy]|ime)\s+(?:(?!\w*mlet)\w+\s+){0,2}?na\s+(espresso|filter)"
    r"(\s*(?:,|aj|a|i|alebo)\s+(?:aj\s+)?(?:na\s+)?(?:(?:moderne|tradicne|klasicke|ovocne)\s+){0,2}(?:espresso|filter))?(?![a-z])"
)
# "80% Arabika + 20% Robusta", "arabica 80% , robusta 20%", "70% Coffea Arabica a 30% Coffea Canephora".
SPECIES_MIX_RE = re.compile(
    r"\d+ ?% (?:\w+ ){0,2}?arabi[ck]\w*.{1,12}?(?<!\d)\d+ ?% (?:\w+ ){0,2}?(?:robust|canephor)"
    r"|\d+ ?% (?:\w+ ){0,2}?(?:robust|canephor)\w*.{1,12}?(?<!\d)\d+ ?% (?:\w+ ){0,2}?arabi[ck]"
    r"|arabi[ck]\w*:? \d+ ?%.{1,5}?robust\w*:? \d+ ?%"
)
# "100% arabika z Indie". Without the 100% it can be a general text about coffee or one part of a blend.
SPECIES_FROM_RE = re.compile(r"(?<!\d)100 ?% (?:arabi[ck]|robust)[a-z]* (zo? [^.;|]{3,120})")
# "Výberová brazílska 100% arabica bez kofeínu", "Zero je 100% kolumbijská arabica".
# "zmes kofeínovej a bezkofeínovej kávy z Kolumbie": both halves are from there.
# Only at the start of a sentence or after "je": not "chutí ako 100% kolumbijská arabica".
SPECIES_ADJECTIVE_RE = re.compile(
    r"(?:^|(?<![a-z])je )(?:[a-z]+ )?(?:([a-z]+) 100 ?% arabi[ck]|100 ?% ([a-z]+) arabi[ck])"
    r"|zmes kofeinovej a bezkofeinovej kavy zo? ([a-z]+)"
)
# "Základom je 100% brazílska arabica. Doplnená je o indickú robustu.": words about the parts of a blend.
PART_OF_BLEND_RE = re.compile(r"(?<![a-z])(?:zaklad|zmes|blend|robust|canephor|dopln|prida|kombin|spaja|spojen)")
# "100% arabica – krajina pôvodu Brazíla – odroda Santos": the label inside a sentence.
INLINE_COUNTRY_RE = re.compile(r"(?<=[–-] )krajina povodu:? ([^–.,;|-]{3,40})")
# "zmes siedmich odrôd Arabicy z troch kontinentov", "Výber plantáží z viacerých krajín sveta".
MANY_COUNTRIES_RE = re.compile(r"(?<![a-z])z (?:dvoch|troch|styroch|piatich|roznych|viacerych) (?:roznych )?(?:krajin|kontinentov)(?![a-z])")
# Not "zmes chutí z rôznych krajín sveta".
BLEND_OF_COUNTRIES_RE = re.compile(r"(?<![a-z])zmes(?:ou)? (?!chut)[^.,]*(?:arabi[ck]|kav|zrn)[^.,]*" + MANY_COUNTRIES_RE.pattern)
# "Boutique Process Ethiopia": a way of processing named after a country, used on a coffee from Brazil.
NAMED_PROCESS_RE = re.compile(r"(?<![a-z])boutique process [a-z]+")
# "Zmes dvoch druhov arabík", "zmesou tých najlepších arabík", "Blend brazílskych káv", "100% ARABICA – ZMES".
# Not "zmes odrôd": several varieties can grow on one farm.
BLEND_OF_RE = re.compile(
    r"(?<![a-z])(?:zmes(?:ou)?|blend(?:om)?) (?:(?:\d+ ?%|(?!(?:zo?|so?|a|na|pre|do|v|odrod\w*) )[^\W\d][\w-]*) ){0,4}?"
    r"(?:arabi(?:k|ky|cy)|kav)(?![a-z])"
    r"|100 ?% arabi[ck]a (?:[–-] )?(?:zmes|blend)(?![a-z])"
)
# "Vittoria je espresso zmes, určená na ...", "predstavuje prvú zmes od založenia našej značky".
IS_BLEND_RE = re.compile(
    r"(?<!nie )(?<![a-z])(?:je|predstavuje) (?:(?!(?:nie|zo?|na|pre|do|v) )[\w-]+ ){0,3}(?:zmes(?:ou)?|blend(?:om)?)"
    r"(?=,| (?:ktor|tvoren|zlozen|od zalozenia))"
)
# "Ide o blend v pomere:", "Je zmesou našej Emílie a bezkofeínovej kávy v pomere 50/50".
BLEND_IN_SHARES_RE = re.compile(r"(?:(?<![a-z])(?<!ak )(?<!pokial )ide o|^je) (?:zmes(?:ou)?|blend(?:om)?) [^.,]{0,80}?(?<![a-z])v pomere(?![a-z])")
# "Kávová zmes Láska je ...", "Náš špeciálny blend vo vlastnej edícii pre ocka": only with the coffee's name beside it.
OWN_BLEND_RE = re.compile(r"(?<![a-z])(?:kavova zmes|nas specialny blend|nasa specialna zmes)(?![a-z])")
# "Zmes troch výberových arabík z Brazílie.": nothing after the country, so no other part is left out.
ENDS_WITH_COUNTRY_RE = re.compile(r" zo? [a-z]+(?: [a-z]+)?[.!]$")
# "Káva nie je zmes arabík", "nejde o zmes", within the same part of the sentence.
NOT_A_BLEND_RE = re.compile(r"(?<![a-z])(?:nie|nejde|ziadn\w+|na rozdiel od)(?![a-z])[^,;]*$")
# "Skúste aj našu zmes arabík": advice to buy another coffee, unless it names this one.
OTHER_COFFEE_RE = re.compile(r"(?<![a-z])(?:skus|vyskus|ochutnaj|odporuc|chutil|pozrite)|\?$")
# "Zmes arabík Kaľamárka": a blend with its own name.
NAMED_BLEND_RE = re.compile(r"(?i:arab[ií]k|arabiky|arabicy|k[áa]v|zmes|blend) (?!(?i:arab[ií]|robust|k[áa]v))([^\W\d_])\w")
# A line cut by inline tags: "30 %" / "El Salvador", "Brazília a" / "Honduras", "Pitalito x" / "Kirinyaga".
UNFINISHED_RE = re.compile(r"(?:%|&|\+|×|(?<![a-z])(?:a|aj|i|x|zo?|so?|vo?|na|od|do|alebo|and|or|from|of|in|with))$")
VARIETIES_RE = re.compile(r"(?<![a-z])(?:odrod|variet)")
# Words many coffees have in their name, so they don't show which coffee a sentence is about.
COMMON_NAME_WORDS = {"kava", "zrnkova", "mleta", "prazena", "vyberova", "bezkofeinova", "coffee", "espresso", "filter", "blend", "zmes"}
# How many lines after its name a page still describes the coffee itself; other products come further down.
OWN_LINES = 60
# "KOLUMBIA", "Shantawene, Sidama, ETIÓPIA": a part of the line that is only a country or a region.
PLACE_RE = re.compile("(?:%s)[aeo]?" % "|".join(re.escape(alias.strip()) for alias in COUNTRY_ALIASES))
# "spolu 500g", "spolu 3 × 1 kg": what all the bags weigh together.
TOGETHER_RE = re.compile(r"(?<![a-z])spolu (\d+ ?[x×] ?)?(\d+(?:[.,]\d+)? ?(?:kg|g))(?![a-z])")
# "4 x 100g", and "3 x 1kg + 1kg ZDARMA" with the free bag.
BAGS_RE = re.compile(r"(?<![\w.,])(\d+ ?[x×] ?\d+(?:[.,]\d+)? ?(?:kg|g))(?![a-z])(?: ?\+ ?(\d+(?:[.,]\d+)? ?(?:kg|g))(?![a-z]))?")
# "COFFEE SET 1+1, 1x250g + 1x500g": the name lists every bag.
LISTED_BAGS_RE = re.compile(r"\d+ ?[x×] ?\d+ ?k?g(?: ?\+ ?\d+ ?[x×] ?\d+ ?k?g)+(?![a-z])( ?\+|.*zdarma)?")
TASTING_RE = re.compile(r"(?<![a-z])(?:balenie|testovac|degustac|ochutnav)")
PART_LINE_RE = re.compile(r"^\d+ ?(?:%|x )")
LEADING_SHARE_RE = re.compile(r"^\d+ ?%")
TRAILING_SHARE_RE = re.compile(r"(?<!\d)\d\d? ?%$")
# Not 100%, which leaves nothing for a next line.
FIRST_SHARE_RE = re.compile(r"^\d\d? ?%|(?<!\d)\d\d? ?%$")
UNIT_LINE_RE = re.compile(r"^(?:kg|gr|g)$", re.I)
WEIGHT_LINE_RE = re.compile(r"^(?:%s) (\d+(?:[.,]\d+)? ?(?:kg|g))$" % WEIGHT_LABELS)
NUMERIC_SIZE_RE = re.compile(r"(?<![a-z])ciselna velkost - (\d+) jednotka \(specificky\) (?:jednotka \(specificky\) )?- (gram|kilogram)")
# Several bags sold together: one bag's weight isn't what the price buys.
SET_RE = re.compile(r"(?<![a-z])(?:set|sada|balik|balicek|trio|duo|kalendar|pack|box)(?![a-z])")
# "Espresso Blend 5+1": the size states one bag, the price buys six.
FREE_BAG_RE = re.compile(r"(?<!\d)\d ?\+ ?1(?!\d)")
# A size option that counts the free bag too: "5+1 (1000g)", stored as "5+1 ( )".
FREE_BAG_OPTION_RE = re.compile(r"(\d) ?\+ ?1 ?(?:\( ?\))?$")
# " - Praženie a balenie: espresso 250g": Upgates appends the chosen variant to the name.
VARIANT_SUFFIX_RE = re.compile(r"\s+-\s+[^:-]{3,40}:\s.*$")
# Smaller amounts on a page are brewing doses, not bags.
MIN_BAG_G = 40
# An offer that isn't one bag: "5000g / 12 mesiacov", "predplatné", "250 g x 4", "4 x 250 g", "250 g, 4 ks".
NOT_ONE_BAG_RE = re.compile(
    r"predplat|subscription|(?<![a-z])(?:mesiac|mesacn|month)|\d ?mes(?![a-z])"
    r"|(?<![\d.,])(?:[2-9]|\d\d+) ?(?:[x×](?![a-z])|ks(?![a-z]))|(?<![a-z])[x×] ?(?:[2-9]|\d\d)"
)
# Euros per 100 g. Real coffees run from about 1.90 to 33; outside this range the
# weight or the price was misread.
PLAUSIBLE_PER_100G = (1, 60)


@dataclass
class PageReading:
    """What the rules made of a page. `gaps` names what they couldn't find."""

    outcome: str
    entries: list = field(default_factory=list)
    gaps: list = field(default_factory=list)
    name: str | None = None


def _fold(text):
    return " ".join(strip_diacritics(text or "").lower().split())


def _walk(node):
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from _walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from _walk(value)


def _types(node):
    kind = node.get("@type")
    return kind if isinstance(kind, list) else [kind]


def json_ld_product(soup):
    """The page's own schema.org Product or ProductGroup, or None."""
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "", strict=False)
        except ValueError:
            continue
        for node in _walk(data):
            # A bare rating snippet repeats the type without a product in it.
            if {"Product", "ProductGroup"} & set(_types(node)) and (node.get("offers") or node.get("hasVariant")):
                return node
    return None


def _offers(product):
    offers = (product or {}).get("offers") or []
    return [o for o in (offers if isinstance(offers, list) else [offers]) if isinstance(o, dict)]


def json_ld_tiers(product):
    """Tiers from a ProductGroup whose variants each state a size and a price, and maybe a roast."""
    tiers = []
    for variant in (product or {}).get("hasVariant") or []:
        if not isinstance(variant, dict):
            continue
        properties = variant.get("additionalProperty") or []
        options = [str(p.get("value") or "") for p in properties if isinstance(p, dict)] if isinstance(properties, list) else []
        texts = [str(variant.get("size") or ""), *options, str(variant.get("name") or "")]
        weight_g = next((w for text in texts if (w := parse_weight(text))), None)
        roast = next((o for o in options if split_roast_variant(o)), None)
        for offer in _offers(variant)[:1]:
            price = normalize_price(offer.get("price"))
            if offer.get("priceCurrency", "EUR") == "EUR" and is_valid_tier(weight_g, price):
                tiers.append({"weight_g": weight_g, "price": price, **({"variant": roast} if roast else {})})
    return tiers


def json_ld_offer_tiers(product):
    """Tiers from a Product with an offer per size, named "Espresso Blend II — 250 g" or "500g / Zrnková káva".

    Raises when one offer can't be read: storing only some sizes would drop the others.
    """
    offers = [o for offer in _offers(product) for o in (_offers(offer) or [offer])]
    own_name = re.compile(re.escape(str((product or {}).get("name") or "")), re.I)
    named = [(offer, own_name.sub("", str(offer.get("name") or "")).strip(" -–—,/|")) for offer in offers]
    named = [(offer, option) for offer, option in named if not NOT_ONE_BAG_RE.search(_fold(option))]
    options = [option for _, option in named]
    # The size comes first, after the coffee's name.
    sizes = [parse_weight(size[0]) if (size := WEIGHT_TOKEN_RE.match(option)) else None for option in options]
    if len(set(sizes) - {None}) < 2:
        return []
    tiers = []
    for (offer, option), weight_g in zip(named, sizes, strict=True):
        price = normalize_price(offer.get("price"))
        if offer.get("priceCurrency", "EUR") != "EUR" or not is_valid_tier(weight_g, price):
            raise ValueError(f"no size or price in euros in the offer {offer.get('name')!r}")
        tiers.append({"weight_g": weight_g, "price": round(price, 2), "variant": _without_weight(option).strip(" -–—,/|")})
    return merge_same_price_options(tiers)


def _prestashop_product(soup):
    tag = soup.find(attrs={"data-product": True})
    try:
        data = json.loads(tag["data-product"]) if tag else {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _selected(soup, selectors, key):
    css = (selectors or {}).get(key)
    node = soup.select_one(css) if css else None
    return node.get_text(" ", strip=True) if node else None


def _meta(soup, *names):
    for name in names:
        tag = soup.find("meta", attrs={"property": name}) or soup.find("meta", attrs={"name": name})
        if tag and tag.get("content"):
            return tag["content"].strip()
    return None


def _page_title(soup):
    return " ".join([_meta(soup, "og:title") or "", soup.title.get_text() if soup.title else ""])


def _title_heading(soup):
    """The h1 that names the product: the one sharing most words with the page's title."""
    headings = [h for h in soup.find_all("h1") if h.get_text(strip=True)]
    starts = (_fold(_meta(soup, "og:title")), _fold(soup.title.get_text() if soup.title else ""))
    leading = [h for h in headings if any(t.startswith(_fold(h.get_text(" "))) for t in starts)]
    if leading:
        return max(leading, key=lambda h: len(h.get_text()))
    title = set(re.findall(r"\w+", _fold(_page_title(soup))))
    words = [set(re.findall(r"\w+", _fold(h.get_text(" ")))) for h in headings]
    # Squared over length: a description sentence shares words too, but is long.
    scores = [len(title & w) ** 2 / max(len(w), 1) for w in words]
    if headings and max(scores):
        return headings[scores.index(max(scores))]
    return headings[0] if len({_fold(h.get_text(" ")) for h in headings}) == 1 else None


def _name_node(soup, selectors=None):
    css = (selectors or {}).get("name") or "h1[itemprop=name], .product_title"
    return soup.select_one(css) or _title_heading(soup)


def find_name(soup, product, selectors=None):
    # Some shops encode the name twice, so one layer of entities is left after parsing: unescape() it.
    node = _name_node(soup, selectors)
    if node and node.get_text(strip=True):
        # Shoptet puts a subtitle inside the heading.
        subtitle = node.select_one(".product-appendix")
        texts = [t for t in node.find_all(string=True) if not subtitle or subtitle not in t.parents]
        return VARIANT_SUFFIX_RE.sub("", " ".join(unescape(" ".join(texts)).split()))
    if product and product.get("name"):
        return unescape(BeautifulSoup(str(product["name"]), "html.parser").get_text(" ", strip=True))
    title = unescape(_meta(soup, "og:title") or "")
    # "Coffee name | Shop" / "Coffee name – Shop": the last part is the shop.
    return re.split(r"\s+(?:\||–|-)\s+(?=[^|–]*$)", title)[0].strip() if title else None


def own_content(html, selectors=None):
    """The page without chrome and without blocks that show other products."""
    soup = BeautifulSoup(html or "", HTML_PARSER)
    title = _name_node(soup, selectors)
    keep = {id(p) for p in title.parents} if title else set()
    for tag in soup(["title", "script", "style", "noscript", "svg", "nav", "header", "footer", "template"]):
        # Some themes wrap the whole page in <header>.
        if not tag.decomposed and id(tag) not in keep:
            tag.decompose()
    for tag in soup.select(RELATED_CSS):
        if not tag.decomposed and id(tag) not in keep:
            tag.decompose()
    for text in soup.find_all(string=lambda s: s and len(s) < 80 and RELATED_RE.match(_fold(s))):
        # Text inside a block already removed has lost its parent.
        block = getattr(text, "parent", None)
        if block is None or block.decomposed or id(block) in keep:
            continue
        heading = _fold(text)
        # Widen to the whole block, which starts with its heading.
        while block.parent and id(block.parent) not in keep and block.parent.name not in ("body", "main", "[document]"):
            around = _fold(block.parent.get_text(" "))
            if not around.startswith(heading) or OWN_FACTS_RE.search(around):
                break
            block = block.parent
        listing = block.find_next_sibling()
        if _fold(block.get_text(" ")) == heading and listing and id(listing) not in keep and not OWN_FACTS_RE.search(_fold(listing.get_text(" "))):
            listing.decompose()  # the products sit beside the heading, not around it
        block.decompose()
    return soup


def page_lines(soup):
    lines = [" ".join(s.split()) for s in soup.get_text("\n").split("\n")]
    joined = []
    for line in filter(None, lines):
        # "Espresso" / "," / "Filter" is one list split over inline tags.
        # So is "12" / "g".
        if joined and (line[0] in ",;" or joined[-1][-1] in ",;" or (UNIT_LINE_RE.match(line) and joined[-1][-1].isdigit())):
            joined[-1] += " " + line
        else:
            joined.append(line)
    return joined


def labelled_values(lines, labels):
    """Values printed after one of `labels`, on the same line or the next one."""
    pattern = re.compile(r"^\W*(?:%s)\s*(?:(?P<colon>[:–-])\s*(?P<value>.*))?$" % labels)
    values = []
    for i, line in enumerate(lines):
        if len(line) > 300:
            continue
        match = pattern.match(_fold(line))
        if not match:
            continue
        following = [v.lstrip(" :–-") for v in lines[i + 1 : i + 8] if v.strip(" :–-")]
        # "40 % Indonesia" / "60 % Colombia", or "Brazília 70%" / "India 30%": a composition runs over several lines.
        shares = max((list(takewhile(share.search, following)) for share in (LEADING_SHARE_RE, TRAILING_SHARE_RE)), key=len)
        if match["value"]:
            value = line[re.search(r"[:–-]", line).end() :].strip()
            # The first share can stand beside the label.
            values.append(", ".join([value, *shares]) if FIRST_SHARE_RE.search(value) else value)
            continue
        values += [", ".join(shares)] if shares else following[:1]
    return values


def _species_mixes(lines):
    """The different arabica and robusta shares the lines state. "100% arabica, 0% robusta" isn't a mix."""
    # "70% Arabica" / "30% Robusta" can stand on two lines.
    lines = [*lines, *(f"{a} {b}" for a, b in pairwise(lines) if len(a) < 20 and len(b) < 20)]
    stated = (re.findall(r"(\d+) ?%", m[0]) for line in lines if (m := SPECIES_MIX_RE.search(line)))
    return {shares for shares in (tuple(sorted(map(int, s))) for s in stated) if sum(shares) == 100 and shares[0]}


def _lines_after_name(lines, name):
    """The lines that describe the coffee itself. Empty when the name isn't a line of its own."""
    folded = [_fold(line) for line in lines]
    start = folded.index(_fold(name)) + 1 if _fold(name) in folded else len(lines)
    return lines[start : start + OWN_LINES]


def _is_set(name):
    # "Kolumbia 2x250g" is one coffee, "Darčekové balenie 2x250g" can be two.
    return bool(SET_RE.search(_fold(name)) or (parse_multipack(name) and TASTING_RE.search(_fold(name))))


def _holds_several_countries(lines, name):
    """Whether this is a set whose page names coffees from more than one country."""
    # "Coffee set, 250g": one bag can't hold several coffees, so the countries are only on offer.
    one_bag = WEIGHT_TOKEN_RE.search(name) and not parse_multipack(name)
    return _is_set(name) and not one_bag and len(_countries_in(_fold(" | ".join(_lines_after_name(lines, name))))) > 1


def _place_country(own_lines):
    """The one country named in lines that hold only a place, or None."""
    found = set()
    for before, line in pairwise(["", *map(_fold, own_lines)]):
        parts = [part.strip() for part in re.split(r"[,/]| [–-] ", line)]
        # "Odroda:" / "Colombia, Castillo" are varieties.
        if len(line) > 60 or re.search(r"\d", line) or any(k in line for k in BLEND_KEYWORDS):
            continue
        if VARIETIES_RE.match(before) or UNFINISHED_RE.search(before):
            continue
        if any(PLACE_RE.fullmatch(part) for part in parts):
            found.update(_countries_in(line))
    return found.pop() if len(found) == 1 else None


def _stated_country(own_lines):
    """The one country a sentence gives this arabica, or None."""
    found = set()
    lines = ["", *map(_fold, own_lines), ""]
    for before, line, after in zip(lines, lines[1:], lines[2:], strict=False):
        for sentence in re.split(r"(?<=[.!?|])\s", line):
            # Another product's name has a bag size.
            if OTHER_COFFEE_RE.search(sentence) or WEIGHT_TOKEN_RE.search(sentence) or re.search(r"(?<![a-z])nie(?![a-z])", sentence):
                continue
            for match in [*SPECIES_ADJECTIVE_RE.finditer(sentence), *INLINE_COUNTRY_RE.finditer(sentence)]:
                around = " ".join([before, line.replace(match[0], ""), after])
                if not PART_OF_BLEND_RE.search(around) and len(_countries_in(line)) == 1:
                    found.update(_countries_in(" ".join(filter(None, match.groups()))))
    return found.pop() if len(found) == 1 else None


def _stated_blend(own_lines, name):
    """"Blend" when the page calls the coffee a blend, the country when all its parts come from one, or None.

    CONFLICT when it is a blend whose countries can't be told.
    """
    name_words = set(re.findall(r"[a-z]{4,}", _fold(name))) - COMMON_NAME_WORDS
    origins = set()
    for before, line in pairwise(["", *own_lines]):
        # A line with a bag size is maybe another product's name, one cut off its teaser.
        if (WEIGHT_TOKEN_RE.search(line) and _fold(name) not in _fold(line)) or line.endswith(("…", "...")):
            continue
        for raw in re.split(r"(?<=[.!?|])\s", line):
            sentence = _fold(raw)
            blend_of, is_blend = BLEND_OF_RE.search(sentence), IS_BLEND_RE.search(sentence) or OWN_BLEND_RE.search(sentence)
            # "Karneval" / "je zmes, ktorú tvoria ...": the name can stand on the line before.
            about_it = name_words & set(re.findall(r"[a-z]+", _fold(f"{before} {raw}")))
            if blend_of and not about_it:
                named = any(m[1].isupper() for m in NAMED_BLEND_RE.finditer(raw)) and not raw.isupper()
                if named or OTHER_COFFEE_RE.search(sentence):
                    blend_of = None
            if is_blend and (not about_it or VARIETIES_RE.search(sentence)):
                is_blend = None
            in_shares = None if VARIETIES_RE.search(sentence) else BLEND_IN_SHARES_RE.search(sentence)
            found = blend_of or is_blend or in_shares
            if not found and not OTHER_COFFEE_RE.search(sentence):
                found = BLEND_OF_COUNTRIES_RE.search(sentence)
            if not found or NOT_A_BLEND_RE.search(sentence[: found.start()]):
                continue
            countries = _countries_in(sentence)
            if not countries:
                origins.add("Blend")
            elif blend_of and len(countries) == 1 and (
                _countries_in(blend_of[0]) == countries or ENDS_WITH_COUNTRY_RE.fullmatch(sentence, blend_of.end())
            ):
                origins.add(countries[0])
            else:
                return CONFLICT  # "zmes arabík z Brazílie a robusty Kaapi Royale": the countries named may not be all
    return CONFLICT if len(origins) > 1 else origins.pop() if origins else None


def find_origin(soup, own, lines, name):
    """(origin text for normalize_origin, blend component countries)."""
    # "80 % Rwanda" / "20 % Colombia", or a set's "1x ... Costa Rica" lines.
    # Not "2x 250g (Cuba alebo Ethiopia)", where the buyer picks.
    parts = list(dict.fromkeys(c for line in lines if PART_LINE_RE.match(line) and " alebo " not in line for c in _countries_in(_fold(line))))
    if len(parts) > 1:
        return "Blend", parts
    named = _countries_in(NAMED_PROCESS_RE.sub("", _fold(name)))
    row = extract_woocommerce_origin(own)
    if row and row != "Blend" and len(named) == 1 and named != [row]:
        return CONFLICT, []  # the page contradicts itself
    if row:
        return row, []
    # "Lokalita" of a set can leave out a country it spells in its own way: Ebenica's "Kolombia".
    detail_labels = ORIGIN_DETAIL_LABELS if _is_set(name) else ORIGIN_DETAIL_LABELS + "|lokalita"
    for value in labelled_values(lines, ORIGIN_LABELS) + labelled_values(lines, detail_labels):
        countries = _countries_in(_fold(value))
        if countries and any(word in _fold(value) for word in BLEND_KEYWORDS):
            return "Blend", countries
        if len(countries) == len(named) == 1 and countries != named:
            return CONFLICT, []
        if countries:
            return ", ".join(countries), countries if len(countries) > 1 else []
        if MANY_COUNTRIES_RE.search(_fold(value)):
            return "Blend", []
    # "Blend dvoch pôvodov, Brazil a Honduras": one sentence stating a composition.
    # A line can hold a composition without a full stop. A short one is another coffee's name, one cut off its teaser.
    long_lines = [_fold(line) for line in lines if len(line) > 40 and not line.rstrip().endswith(("…", "..."))]
    sentences = [*re.split(r"[.!?|]\s", _fold(own.get_text(" "))), *long_lines]
    stated = [_countries_in(s) for s in sentences if BLEND_SENTENCE_RE.search(s) and len(s) < 400]
    stated = [countries for countries in stated if len(countries) > 1]
    if stated:
        # The first can name only some of the countries. One that lacks any of them is about another coffee, e.g. in a review.
        countries = max((c for c in stated if set(c) >= set(stated[0])), key=len)
        # In a set the sentence can be about one of its coffees: another country beside it shows that.
        others = _countries_in(_fold(" | ".join(_lines_after_name(lines, name)))) if SET_RE.search(_fold(name)) else []
        return "Blend", countries if set(others) <= set(countries) else []
    if not normalize_origin(None, name):
        countries = _countries_in(_fold(_page_title(soup)))
        # A set's title can name one of its coffees: "Set espresso káv - Brazília, B50, B80".
        if len(countries) == 1 and not SET_RE.search(_fold(name)):
            return countries[0], []
        # Two species mixed are a blend, whatever the countries. Several different mixes belong to several coffees.
        # A line with a bag size is a product's name, maybe another one's.
        own_lines = [_fold(line) for line in lines if not WEIGHT_TOKEN_RE.search(line)]
        if _species_mixes([_fold(name)]) or len(_species_mixes(own_lines)) == 1:
            return "Blend", []
        species_from = {c for line in own_lines for m in SPECIES_FROM_RE.findall(line) for c in _countries_in(m)}
        if len(species_from) == 1:
            return species_from.pop(), []
        own_lines = _lines_after_name(lines, name)
        # In a set, a line with a country is only one of its coffees.
        # A blend's page can call one of its parts "100% brazílska arabika".
        blend = any(word in _fold(name) for word in BLEND_KEYWORDS)
        country = None if _is_set(name) else (None if blend else _stated_country(own_lines)) or _place_country(own_lines)
        return _stated_blend(own_lines, name) or country, []
    return None, []


def find_process(lines, name):
    values = [v for v in labelled_values(lines, PROCESS_LABELS) if len(v) <= 120 and not ROAST_DEGREE_RE.match(_fold(v))]
    # Each coffee of a set can have its own.
    if _is_set(name) and len({normalize_process(_fold(v)) for v in values}) > 1:
        return None
    known = next((v for v in values if normalize_process(_fold(v)) != "other"), None)
    # A stated method we have no word for is "other"; a bare number isn't a method.
    value = known or next((v for v in values if len(v) <= 60 and not re.search(r"\d", v)), None)
    if value and re.search(r"(?<!pulped )natural|such[ey]|prirodn", _fold(value)) and re.search(r"(?<!semi-)washed|mokr|premy[tv]|pran(?:a|im)", _fold(value)):
        return "other" if normalize_process(_fold(value)) == "washed" else _fold(value)
    return _fold(value) if value else None


def find_roast(soup, own, name):
    if OMNI_SENTENCE_RE.search(_fold(own.get_text(" "))):
        return "omni"
    stated = extract_stated_roast_type(own) or _name_roast_type(_page_title(soup))
    if stated:
        return stated
    text = _fold(own.get_text(" "))
    roasted_for = {"omni" if both else roast for roast, both in ROASTED_FOR_RE.findall(text)}
    if len(roasted_for) == 1:
        return roasted_for.pop()
    advised = set(RECOMMENDED_RE.findall(text))
    if len(advised) == 1:
        return {"espress": "espresso", "filt": "filter"}[advised.pop()]
    advice = LABELLED_ADVICE_RE.search(text)
    return advice.lastgroup if advice else None


def find_category_roast(soup):
    """Roast type of the shop categories the product itself is filed under, "omni" for both filter and espresso."""
    nodes = soup.select(".posted_in a, .breadcrumb a, .breadcrumbs a, .woocommerce-breadcrumb a, [itemprop=category]")
    texts = [n.get("content") or n.get_text(" ", strip=True) for n in nodes]
    found = {normalize_roast_type(t) for t in texts if len(t) < 60} - {None}
    if found == {"filter", "espresso"}:
        return "omni"
    return found.pop() if len(found) == 1 else None


def _woocommerce_ids(soup, title):
    """The coffee's possible ids: on the page, then on the product block around its name. Related products carry theirs.

    They differ on a landing page that shows a product: nothing on it carries the page's own id.
    """
    block = title.find_parent(class_="type-product") if title else None
    classes = [*(soup.body.get("class", []) if soup.body else []), *(block["class"] if block else [])]
    return [m[1] for c in classes if (m := re.fullmatch(r"post(?:id)?-(\d+)", c))]


def _woocommerce_form(soup, own_ids):
    """The coffee's own order form, or None. Without an id, only a page with forms for one product settles whose it is."""
    forms = soup.find_all(attrs={"data-product_variations": True})
    if own_ids:
        return next((f for i in own_ids for f in forms if f.get("data-product_id") == i), None)
    # The theme may repeat the coffee's form.
    return forms[0] if len({f.get("data-product_id") or f["data-product_variations"] for f in forms}) == 1 else None


def find_tiers(soup, product, selectors=None):
    if (selectors or {}).get("sizes"):
        return extract_clicked_sizes(soup, selectors["sizes"])
    if {"price", "weight"} <= set(selectors or {}) and (tiers := extract_printed_sizes(soup, selectors)):
        return tiers
    form = _woocommerce_form(soup, _woocommerce_ids(soup, _name_node(soup, selectors)))
    tiers = extract_woocommerce_variations(form)
    if tiers:
        return tiers
    for extract in (extract_shoptet_variations, extract_upgates_variations, extract_shopify_variations, extract_webnode_variations):
        tiers = extract(soup)
        if tiers:
            return tiers
    return json_ld_tiers(product) or json_ld_offer_tiers(product) or extract_radio_variations(soup) or extract_offer_table_variations(soup)


def whole_offers(tiers, text):
    """The tiers of a "5+1" offer with the weight of all its bags.

    None unless `text` says so for every size ("6x 1000 alebo 6x 250g"): the size in "5+1 (1500g)" can be the total already.
    """
    offers = []
    for tier in tiers:
        option, size = FREE_BAG_OPTION_RE.match(tier.get("variant", "")), tier["weight_g"]
        bags = int(option[1]) + 1 if option else 0
        if not option or not re.search(rf"(?<!\d){bags} ?[x×] ?(?:{size}(?![\d.,])|{size / 1000:g} ?kg)", text):
            return []
        offers.append({**{k: v for k, v in tier.items() if k != "variant"}, "weight_g": size * bags})
    return offers


PRICE_CSS = ".summary .price, .product .price, .elementor-widget-woocommerce-product-price .price"


def _own_nodes(page, css, own_ids, selectors=None):
    """The nodes matching `css` that belong to the coffee, not to another product's card."""
    title = _name_node(page, selectors)
    around_name = {id(parent) for parent in title.parents} if title else set()
    own_classes = {f"post-{i}" for i in own_ids}
    for node in page.select(css):
        block = node.find_parent(class_=["product", "type-product"])
        if not block or id(block) in around_name or not own_classes.isdisjoint(block["class"]):
            yield node


def _amounts(price, css):
    return {normalize_price(p.get_text(" ", strip=True)) for p in price.select(css)} - {None}


def _sale_price(own, own_ids, selectors, stated):
    """The price a WooCommerce coffee on sale shows in place of the `stated` one, which it crosses out, or None.

    A theme's links to the previous and next product show their sales inside the coffee's own block.
    """
    if not any(own.select_one(f".type-product.sale.post-{i}") for i in own_ids):
        return None
    shown = [(_amounts(price, "del .amount"), _amounts(price, "ins .amount")) for price in _own_nodes(own, PRICE_CSS, own_ids, selectors)]
    sale = set().union(*(new for old, new in shown if old == {stated}))
    return sale.pop() if len(sale) == 1 else None


def _visible_price(own, own_ids, selectors=None):
    """The price printed beside the coffee."""
    for price in _own_nodes(own, PRICE_CSS, own_ids, selectors):
        for old in price.find_all("del"):
            old.extract()
        prices = _amounts(price, ".amount")
        return prices.pop() if len(prices) == 1 else None
    return None


def find_price(soup, own, product, selectors=None):
    """The one price a buyer pays, or None when the page states a range."""
    stated = _stated_price(soup, own, product, selectors)
    return _sale_price(own, _woocommerce_ids(soup, _name_node(soup, selectors)), selectors, stated) or stated


def _stated_price(soup, own, product, selectors=None):
    """The one price the page states for itself, or None when it states a range."""
    chosen = _selected(soup, selectors, "price")
    if chosen:
        return normalize_price(chosen)
    presta = _prestashop_product(soup).get("price_amount")
    if presta:
        return round(float(presta), 2)
    for offer in _offers(product):
        spec = offer.get("priceSpecification") or {}
        spec = (spec[0] if spec else {}) if isinstance(spec, list) else spec
        if (offer.get("priceCurrency") or spec.get("priceCurrency") or "EUR") != "EUR":
            continue
        if offer.get("lowPrice") and offer.get("lowPrice") != offer.get("highPrice", offer["lowPrice"]):
            return None
        price = normalize_price(offer.get("price") or offer.get("lowPrice") or spec.get("price"))
        if price:
            return price
    price = normalize_price(_meta(soup, "product:price:amount"))
    if price:
        return price
    own_ids = _woocommerce_ids(soup, _name_node(soup, selectors))
    tag = soup.select_one("[itemprop=price]")
    # When the first one isn't surely the coffee's, a later one isn't either.
    if tag and tag in _own_nodes(soup, "[itemprop=price]", own_ids, selectors):
        return normalize_price(tag.get("content") or tag.get_text(" ", strip=True))
    return _visible_price(own, own_ids, selectors)


def _title_weight(soup):
    """The one bag size in the page's title: "Zambia Moni Zambezi – zrnková káva 80 g"."""
    weights = {parse_weight(t) for t in WEIGHT_TOKEN_RE.findall(_page_title(soup))}
    return weights.pop() if len(weights) == 1 and min(weights) >= MIN_BAG_G else None


def _whole_set_weight(soup, own, lines):
    """Weight of all bags of a set, when the page states it and its count of bags gives the same. None otherwise."""
    text = _fold(own.get_text(" "))
    bags = {parse_weight(bag) + (parse_weight(free) or 0) for bag, free in BAGS_RE.findall(text)}
    stated = {parse_weight(t) for v in labelled_values(lines, WEIGHT_LABELS) for t in WEIGHT_TOKEN_RE.findall(v)}
    stated |= {parse_weight("".join(total)) for total in TOGETHER_RE.findall(text)} | {extract_woocommerce_weight(own)}
    agreed = bags & stated
    # The page can show another set too: the title says which total is this one's.
    if len(agreed) > 1:
        agreed &= {_title_weight(soup)}
    return agreed.pop() if len(agreed) == 1 else None


def find_weight(soup, product, own, lines, name, selectors=None):
    """Weight of the bag the stated price buys, or None when that isn't certain.

    A weight printed without a label doesn't count: it can be a delivery limit or a brewing dose.
    """
    chosen = parse_weight(_selected(soup, selectors, "weight") or "")
    if chosen:
        return chosen
    if listed := LISTED_BAGS_RE.search(_fold(name)):
        # More follows: "+ 250g zdarma".
        return None if listed[1] else sum(parse_weight(bag) for bag in listed[0].split("+"))
    # "9 Grams Coffee" is a brand, not a bag.
    in_name = [w for t in WEIGHT_TOKEN_RE.findall(name) if (w := parse_weight(t)) and w >= MIN_BAG_G]
    if parse_multipack(name) or in_name:
        return parse_weight(name) if parse_multipack(name) else in_name[0]
    if SET_RE.search(_fold(name)):
        return _whole_set_weight(soup, own, lines)
    in_data = [parse_weight(str(product.get(key) or "")) for key in ("size", "name")] if product else []
    # A ProductGroup with one size: its only variant names it ("Colombia · 200 g").
    in_data += [parse_weight(str(v.get("size") or "")) for v in (product or {}).get("hasVariant") or [] if isinstance(v, dict)]
    if len(sizes := set(in_data) - {None}) == 1:
        return sizes.pop()
    for attribute in (_prestashop_product(soup).get("attributes") or {}).values():
        if isinstance(attribute, dict) and parse_weight(attribute.get("name")):
            return parse_weight(attribute["name"])
    stated = {parse_weight(t) for v in labelled_values(lines, WEIGHT_LABELS) for t in WEIGHT_TOKEN_RE.findall(v)}
    stated -= {None}
    # "Hmotnosť 1 kg", without a colon.
    stated |= {parse_weight(m[1]) for line in lines if (m := WEIGHT_LINE_RE.match(_fold(line)))}
    # More kávy: "Číselná veľkosť - 200" / "Jednotka (špecificky) - gramy".
    stated |= {int(n) * (1 if unit == "gram" else 1000) for n, unit in NUMERIC_SIZE_RE.findall(" ".join(map(_fold, lines)))}
    if not stated:
        stated = {extract_woocommerce_weight(own) or _title_weight(soup)} - {None}
    return stated.pop() if len(stated) == 1 else None


def _woocommerce_stock(soup, title):
    """Stock of every option, or of the coffee itself when it has none."""
    own_ids = _woocommerce_ids(soup, title)
    if not own_ids:
        return []
    variations = woocommerce_variations(_woocommerce_form(soup, own_ids))
    options = [STOCK_BY_WOOCOMMERCE.get(v.get("is_in_stock")) for v in variations]
    own = next((block for i in own_ids if (block := soup.select_one(f".type-product.post-{i}"))), None)
    return options or [STOCK_BY_WOOCOMMERCE[c] for c in (own["class"] if own else []) if c in STOCK_BY_WOOCOMMERCE]


def _webnode_stock(soup):
    """Stock of every option on a Webnode product page, or of the coffee itself when it has none."""
    block = soup.select_one("[data-wnd_product_data]")
    if not block:
        return []
    # Some shops only put their own "Vypredané" label on the coffee and leave the data at "available".
    if any(_fold(label.get_text(" ", strip=True)) == "vypredane" for label in block.select(".prd-label")):
        return ["out-of-stock"]
    try:
        data = json.loads(block["data-wnd_product_data"])
        return [STOCK_BY_WEBNODE.get(option.get("out_of_stock")) for option in data.get("variants") or [data]]
    except (ValueError, AttributeError, TypeError):
        return []


def _schema_stock(product, title):
    """Stock of every offer in the page's JSON-LD, else in the microdata around the coffee's name."""
    items = [product or {}, *((product or {}).get("hasVariant") or [])]
    stated = [o.get("availability") for item in items if isinstance(item, dict) for o in _offers(item)]
    scope = title.find_parent(itemtype=SCHEMA_PRODUCT_RE) if title else None
    if not stated and scope:
        stated = [t.get("href") or t.get("content") for t in scope.select("[itemprop=availability]")
                  if t.find_parent(itemtype=SCHEMA_PRODUCT_RE) is scope]
    return [STOCK_BY_SCHEMA.get(str(value or "").rsplit("/", 1)[-1]) for value in stated]


def find_stock(soup, product, tiers, selectors=None):
    """Stock status, or None when unstated. One option in stock means the coffee is in stock."""
    # PrestaShop's offer covers only the option the page opens on.
    if (_prestashop_product(soup).get("quantity_all_versions") or 0) > 0:
        return "in-stock"
    title = _name_node(soup, selectors)
    stated = _woocommerce_stock(soup, title) or _webnode_stock(soup)
    if not stated:
        stated = _schema_stock(product, title)
        # Upgates' one offer doesn't cover every option either: the others are unstated.
        options = [o for o in soup.select("select.variantsObject option") if o.get("value") != "--"]
        stated += [None] * (max(len(options), len(tiers)) - len(stated))
    # An option that states nothing could be on sale, so it rules out "sold out".
    return next((s for s in ("in-stock", "pre-order", None, "out-of-stock") if s in stated), None)


def is_product_page(soup, product, selectors=None):
    """True when the page's markup says it sells one product."""
    if soup.body and "type-category" in soup.body.get("class", []):
        return False  # a Shoptet listing, which has add-to-cart forms too
    if _meta(soup, "og:type") == "product.group":
        return False  # a listing on popradske.sk, whose JSON-LD holds the products it lists
    if soup.body and any(re.fullmatch(r"page-id-\d+", c) for c in soup.body.get("class", [])):
        return False  # a WordPress page that promotes a coffee; the coffee has its own product page
    return bool(
        product
        or _selected(soup, selectors, "price")
        or _meta(soup, "og:type") == "product"
        or _meta(soup, "product:price:amount")
        or _prestashop_product(soup)
        or soup.select_one(
            "form.cart, form.variations_form, input[name=productId], select.variantsObject, "
            "[data-wnd_product_data], "
            "body.single-product, [itemtype$='schema.org/Product'], form[action*='/cart/add'] [name=id]"
        )
    )


def read_page(html, url, today, listed_under=None, selectors=None):
    """Read one product page's HTML. `listed_under`: its discovery.ListedUnder, if the shop has listings per roast."""
    soup = BeautifulSoup(html or "", HTML_PARSER)
    product = json_ld_product(soup)
    name = find_name(soup, product, selectors)
    if not name or not is_product_page(soup, product, selectors):
        return PageReading(NOT_COFFEE, name=name)
    # Tea can come from a coffee country, and its name needn't say tea. The shop's own product type does.
    if not is_coffee(name) or not is_coffee(shopify_product(soup).get("type")):
        return PageReading(NOT_COFFEE, name=name)

    own = own_content(html, selectors)
    lines = page_lines(own)
    origin, blend_origins = find_origin(soup, own, lines, name)
    process = find_process(lines, name)
    roast_type = find_roast(soup, own, name)
    listed_bags = LISTED_BAGS_RE.search(_fold(name))
    several_bags = FREE_BAG_RE.search(name) and not listed_bags
    # The options repeat the list of bags, so they'd give the size of its first one.
    tiers = [] if listed_bags else find_tiers(soup, product, selectors)
    if several_bags:
        tiers = whole_offers(tiers, _fold(own.get_text(" ")))

    # A cap or a cup has a name and a price too: something must say coffee.
    says_coffee = bool(
        origin or process or roast_type or normalize_origin(None, name)
        or normalize_roast_type(name) or COFFEE_WORD_RE.search(_fold(name))
    )
    # A set of a cup and coffee names countries too, so they show that it is coffee only beside "4x250 g".
    if not origin and _holds_several_countries(lines, name):
        says_coffee = says_coffee or bool(parse_multipack(name))
        origin = "Blend" if says_coffee else None
    packaging = []
    if not tiers:
        price = find_price(soup, own, product, selectors)
        if price:
            weight_g = _whole_set_weight(soup, own, lines) if several_bags else find_weight(soup, product, own, lines, name, selectors)
            packaging = [{"weight": f"{weight_g} g" if weight_g else "", "price": price}]
    if not says_coffee:
        return PageReading(UNCLEAR, gaps=["is_coffee"], name=name)
    if not tiers and not packaging:
        return PageReading(UNCLEAR, gaps=["price"], name=name)

    raw = {
        "name": name,
        "origin": origin,
        "blend_origins": blend_origins,
        "process": process,
        "roast_type": "omni" if roast_type == "omni" else None,
        "packaging": packaging,
        "is_decaffeinated": True if DECAF_RE.search(_fold(name)) else None,
        "stock_status": find_stock(soup, product, tiers, selectors),
    }
    # After find_stock(), which counts every option.
    tiers = buyable_sizes(tiers)
    own_category = find_category_roast(soup)
    listed_roast = listed_under.roast_type if listed_under else None
    text = _fold(own.get_text(" "))
    # Only the shop's two listings can show that a coffee isn't filed under filter: a breadcrumb is one path of several.
    only_espresso = bool(
        listed_under and listed_under.only and listed_roast == "espresso" and own_category in (None, "espresso")
        and OMNI_RE.search(text) and not BOTH_ROASTS_RE.search(text)
    )
    hints = Hints(
        variation_tiers=tiers or None,
        roast_type=roast_type,
        # The product's own categories settle "both"; a listing's links can't, because they include recommended coffees.
        category_roast_type="omni" if own_category == "omni" else listed_roast or own_category,
        only_espresso=only_espresso,
    )
    entries = normalize_products(raw, url, today, hints)
    gaps = sorted({gap for e in entries for gap in e.get("missing_fields", [])})
    low, high = PLAUSIBLE_PER_100G
    per_100g = [t["price"] / t["weight_g"] * 100 for e in entries for t in e["packaging"] if t["weight_g"]]
    if any(not low <= p <= high for p in per_100g):
        return PageReading(UNCLEAR, gaps=["implausible_price"], name=name)
    return PageReading(COFFEE, entries, gaps, name)
