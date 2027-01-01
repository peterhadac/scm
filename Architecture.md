# Scraping pipeline

Once a day the scraper visits every roaster in `roasters.yaml`, finds its product pages, reads each one with fixed rules and stores the result in `data/products.yaml`. There is no AI in it: see [ADR 0001](./docs/adr/0001-no-ai-in-extraction.md). Terms are in [`GLOSSARY.md`](./GLOSSARY.md). Rules for changing the scraper, the options in `roasters.yaml` and the checks that raise issues are in [`scraper/CLAUDE.md`](./scraper/CLAUDE.md).

```
roasters.yaml ─► discover product URLs ─► fetch each page ─► read it with rules ─► data/products.yaml ─► Astro build
```

| Module | Does |
|---|---|
| `scraper/scrape.py` | The run: takes each roaster through the modules below and decides what to keep or drop |
| `scraper/discovery.py` | Finds product URLs and fetches pages, politely |
| `scraper/rules.py` | Finds the facts on one product page (`read_page()`) |
| `scraper/normalize.py` | Shop-platform data (WooCommerce, Shoptet, Upgates, Shopify, Webnode) and our controlled vocabularies |
| `scraper/storage.py` | Loads, validates and saves `roasters.yaml`, the scraped data and the price history |
| `scraper/reporting.py` | Health records, GitHub annotations and summary, the flagged report |
| `scraper/compare_rules.py` | Reports how the rules read pages against the stored data, for work on the rules |
| `scraper/data_quality.py` | Counts what was read at each roaster after a scrape, and finds drops |
| `scraper/roaster_health.py` | Opens, updates and closes the "Roaster health" issues |
| `scraper/check_links.py` | Once a week, checks that the roasters' websites still work and keeps the "Roaster links to check" issue |

## Discovery

`discover_product_urls()` fetches the listing page(s), follows pagination and keeps links that could be a product: same domain, no plumbing segment in the path (`looks_like_product_link()`), and link text that isn't equipment, vouchers, chocolate or tea (`is_coffee()`). It is a first pass; whatever slips through is judged on its own page.

- A timeout or refused connection is retried once after 10 s. HTTP errors are not retried, except 429 (see "Politeness and limits").
- **PrestaShop variant URLs:** links carry the default variant's id, which moves with stock. `collapse_prestashop_variants()` maps them back to the stored URL, unless no link of the shop has such an id any more: then the shop was rebuilt and the stored URL is dead.
- **A slash at the end:** a link that differs from a stored coffee's URL only in its last `/` is that coffee (`stored_slashes()`), so it keeps its stored URL and price history.
- **Language:** crawl4ai asks for English pages. A shop that then answers with translated names gets `language: sk` in `roasters.yaml`.

Each roaster's run ends with one status. Coffees are dropped only when every listing page was read, because only then is a missing coffee known to be gone:

| Status | When | Stored coffees that weren't found |
|---|---|---|
| `ok` | Every listing page was read | Delisted: dropped |
| `partial` | A later listing page or an extra listing couldn't be read, or a listing has more than `MAX_PAGES` (30) pages | Kept |
| `partial` | Every listing page was read, but more than half of the product pages couldn't be | Dropped, as for `ok` |
| `suspect` | The listing looked fine, but more than half of the roaster's coffees, and at least 3, are missing from it. That is more likely a redesign than a real change. `accept_delist_before` accepts a real one | Kept |
| `needs_js` | The listing has almost no text, so it is probably built with JavaScript, or it suddenly has no products | All kept, no page is read |
| `failed` | The listing couldn't be fetched, or the roaster's run crashed or took over 15 minutes | All kept, nothing from this run is used |

## Reading a page

`read_page()` returns one of three outcomes. It never guesses; what the page doesn't state is a gap.

| Outcome | When |
|---|---|
| `coffee` | The page sells one product, its name isn't non-coffee, something on it says coffee, and it has a price |
| `not_a_product` | No product markup, a listing page, or a non-coffee name |
| `unclear` | A product with no readable price, a price per 100 g outside `PLAUSIBLE_PER_100G`, or no sign that it is coffee |

- **Prices** come from the shop's embedded data for every bag size (WooCommerce `data-product_variations`, Shoptet `trackingScript`, Upgates `var upgates`, Shopify `var meta`, Webnode `data-wnd_product_data`, JSON-LD variants or offers named by size, OpenCart radio buttons that print a price, a microdata table with a row per option). The visible price is only the selected size's. When WooCommerce shows a sale price (`<ins>`) for the coffee or an option, that one counts, because the data beside it can keep the crossed-out price. When a shop's pages have no such data but print a price beside every size, `selectors.price` and `selectors.weight` match them all. Or the browser can click every size and note the price shown (`selectors.sizes`). If a printed, clicked, radio-button or JSON-LD offer's size has no price, the coffee is flagged and its stored packs stay. A WooCommerce or Shoptet order form, or a printed price, that belongs to a related product is never read. Without such data, the one stated price is used, and only with a weight that is certain. A set's weight is certain when its bags ("4 x 100g") add up to the total the page states. Or when its name lists every bag ("1x250g + 1x500g"). The shipping weight in a page's hidden data isn't used: it often includes the packaging. A pack's `variant` is the shop's own, untranslated name for any other option, such as the grind. From a microdata table, a grind that doesn't change the price isn't kept.
- **Origin** is a country, or Hawaii, from `data/coffee_origins.yaml`, stated on the page or else in the name. Several countries, or a word for a blend or a mix of arabica and robusta without a country, give `Blend`, and the countries the page names go into `blend_origins`. A page that only calls the coffee a blend ("zmes dvoch arabík") gives `Blend` too, or the country when all its parts come from one ("blend brazílskych káv"). A line that is only a place ("Sidama Bensa, ETIÓPIA") counts as stated when it stands near the name. A name and an origin row that disagree are a gap.
- **Roast type**, in order: a capsule or drip-bag word in the name; the roasts the shop offers as options; espresso or filter in the name; what the page says; the category that lists the coffee, from `roast_type_urls` or the page itself (a coffee whose own page files it under both gets both roasts; the listings can't settle that, because they also link recommended coffees). An option for automatic machines ("Automat") counts as espresso and keeps its label. Grind options never count. An omni roast is listed as both filter and espresso, unless the shop files it only under espresso, and a page selling both roasts becomes two entries with the same URL ([ADR 0004](./docs/adr/0004-blends-and-both-roasts.md)).
- **Process** comes from a label or the name, and stays `null` when neither states it. A method we have no value for is `other`.
- **Stock** comes only from shop data about this coffee (`find_stock()`): PrestaShop's total, WooCommerce's variations or product class, Webnode's product data or the shop's own "Vypredané" label, then schema.org offers in JSON-LD or microdata. A coffee is `out-of-stock` only when every option is. A pack size whose every option is sold out is left out while another size can be bought (`buyable_sizes()`); only WooCommerce, Shoptet and Shopify pages tell that per size. A coffee roasted to order is `in-stock`, because it can be bought. What the page doesn't state stays `null`; an order button alone states nothing.
- **Other products on the page** are removed before reading (`own_content()`).

## What is stored

`data/products.yaml` holds a list of entries per roaster, in the shape set by [`data/products.schema.yaml`](./data/products.schema.yaml). Only `ok` entries are on the site:

| Status | Meaning |
|---|---|
| `ok` | Name, origin and every pack's weight and price are known. Process may be `null`, because many roasters don't state it. So may the roast type: `missing_fields` then says so, and the site shows "Roast not stated" |
| `incomplete` | A coffee without an origin or a weight. `missing_fields` says what is missing, the roast type included |
| `unclear` | The page gave no believable price or no sign that it is coffee, or the rules failed on it |
| `not_a_product` | Not one coffee's product page |

`merge_reading()` decides what a page's new reading does to the stored entry:

- **Read in full:** stored as `ok`, `last_seen` moves to today.
- **Only the roast type is missing:** stored as `ok` without one. If the coffee was published with a roast type, the next rule comes first; after its 21 days the coffee stays on the site, but as "Roast not stated".
- **Not read in full, but published before:** the last good entry stays, marked `flagged` with what is missing. `last_seen` doesn't move. `FLAGGED_GRACE_DAYS` (21) after it, the coffee leaves the site.
- **Not read in full, never published:** stored as `incomplete` or `unclear`.
- **Not coffee by its name:** stored as `not_a_product` at once.

A page that couldn't be fetched, or came back almost empty, changes nothing. Its coffee stays published however long that lasts, and `last_seen` shows its age.

Every page is read on every run, so a better rule takes effect on the next one. `build_flagged_report()` lists every page that wasn't read in full, the new ones first, with the coffees shown as "Roast not stated" apart from those off the site. It starts with the published coffees called a blend but read with one origin, where a rule may have read only part of the composition. How to fix them: [`docs/improving-extraction-rules.md`](./docs/improving-extraction-rules.md).

## Finished weeks

`scripts/save-weeks.ts` runs before the daily scrape and saves every finished ISO week from
2026-53 as `data/weeks/<week>.json`. A week is finished only after its Sunday is over in UTC.
The file is a snapshot of `buildDigest()` at that Sunday: price history is cut to Sunday before
the two-prices-on-one-day check, and the rows come from today's `data/products.yaml`. Existing
files are never changed or deleted. The site and RSS feeds read these snapshots only; they never
recalculate an old week from later history.

## Histories and health

- **Prices:** `data/price_history.csv` only grows. It gets a row when a pack's price is new or changed, so a run without changes adds nothing. A pack is identified by roaster, URL, weight and variant, plus the roast type when one URL holds both roasts. `correction` is `1` where the old AI extraction had recorded another price, or where a coffee was on sale before we could show it. That includes every coffee first seen when a roaster is read again after more than 7 days (`UNREAD_ROASTER_DAYS`). With it the site doesn't report the row as a price change or a new coffee.
- **Quality:** `data/quality_history.csv` gets a row when a roaster's counts change, so a row holds until the next one. A second run on the same day replaces that day's rows. `read` counts the product pages read in full in that run; the others count everything stored as flagged, incomplete, unclear or missing a fact. A coffee published without its roast type counts only under `missing_roast_type`. Counting every `ok` entry instead would hide a problem for up to 21 days. The site never reads this file.
- **Health:** `data/scrape_status.yaml` has each roaster's last status, date and product list, and `consecutive_non_ok`: how many runs in a row were not `ok`. A roaster left out of a run (`--only`) keeps its record.

## Politeness and limits

The scraper calls itself `SlovakCoffeeMap` with a link to the site (`USER_AGENT` in `discovery.py`), so shops can recognise it. Keep it that way: shops are asked to allow it by that name.

Up to 8 roasters run at once. One roaster's pages are fetched one at a time, 1 s apart (0.3 s for listings; longer where the shop's robots.txt asks for it, `crawl_delay`), one request per product. When a shop answers "too many requests" (HTTP 429), the scraper waits 60 s and goes slower; after three such waits it asks that shop for nothing more in that try. Shopify counts requests per IP address, so it can refuse even the first one. A roaster that takes over 15 minutes is `failed` and keeps its data. Roasters that `failed` sooner get one second try after all the others, because most were throttled early in the run. Shoptet shops sometimes answer GitHub's servers with HTTP 403; nothing in the scraper can fix that.
