# Scraping pipeline

Once a day the scraper visits every roaster in `roasters.yaml`, finds its product pages, reads each one with fixed rules and stores the result in `data/products.yaml`. There is no AI in it: see [ADR 0001](./docs/adr/0001-no-ai-in-extraction.md). Terms are in [`GLOSSARY.md`](./GLOSSARY.md).

```
roasters.yaml ─► discover product URLs ─► fetch each page ─► read it with rules ─► data/products.yaml ─► Astro build
```

| Module | Does |
|---|---|
| `scraper/scrape.py` | The run: takes each roaster through the modules below and decides what to keep or drop |
| `scraper/discovery.py` | Finds product URLs and fetches pages, politely |
| `scraper/rules.py` | Finds the facts on one product page (`read_page()`) |
| `scraper/normalize.py` | Shop-platform data (WooCommerce, Shoptet, Upgates, Shopify) and our controlled vocabularies |
| `scraper/storage.py` | Loads, validates and saves `roasters.yaml`, the scraped data and the price history |
| `scraper/reporting.py` | Health records, GitHub annotations and summary, the flagged report |
| `scraper/compare_rules.py` | Reports how the rules read pages against the stored data, for work on the rules |
| `scraper/data_quality.py` | Counts what was read at each roaster after a scrape, and finds drops |

## Discovery

`discover_product_urls()` fetches the listing page(s), follows pagination and keeps links that could be a product: same domain, no plumbing segment in the path (`looks_like_product_link()`), and link text that isn't equipment, vouchers, chocolate or tea (`is_coffee()`). It is a first pass; whatever slips through is judged on its own page.

- A timeout or refused connection is retried once after 10 s. HTTP errors are not retried.
- A listing that can't be fetched, looks JS-rendered or suddenly has no products leaves the roaster's stored data untouched.
- Discovery that breaks off halfway, or hits `MAX_PAGES`, makes the run `partial`: what was found is processed, the rest is kept.
- **PrestaShop variant URLs:** links carry the default variant's id, which moves with stock. `collapse_prestashop_variants()` maps them back to the stored URL.
- **`roast_type_urls`:** some shops reveal the roast type only through the category that lists a coffee. `discover_roast_type_hints()` crawls those categories.

## Reading a page

`read_page()` returns one of three outcomes. It never guesses; what the page doesn't state is a gap.

| Outcome | When |
|---|---|
| `coffee` | The page sells one product, its name isn't non-coffee, something on it says coffee, and it has a price |
| `not_a_product` | No product markup, a listing page, or a non-coffee name |
| `unclear` | A product with no readable price, a price per 100 g outside `PLAUSIBLE_PER_100G`, or no sign that it is coffee |

- **Prices** come from the shop's embedded data for every bag size (WooCommerce `data-product_variations`, Shoptet `trackingScript`, Upgates `var upgates`, Shopify `var meta`, JSON-LD variants). The visible price is only the selected size's. Without such data, the one stated price is used, and only with a weight that is certain.
- **Origin** is matched against `data/coffee_origins.yaml`. Several countries give `Blend`. A name and an origin row that disagree are a gap.
- **Roast type**, in order: a capsule or drip-bag word in the name; espresso or filter in the name; the page's label; the category hint. Grind options never count. An omni roast is listed as both filter and espresso, and a page selling both roasts becomes two entries with the same URL.
- **Process** comes from a label or the name, and stays `null` when neither states it.
- **Other products on the page** are removed before reading (`own_content()`).

## What is stored

`merge_reading()` decides, per page:

- **Read in full:** stored as `ok`, `last_seen` moves to today.
- **Not read in full, but published before:** the last good entry stays, marked `flagged` with what is missing. `last_seen` doesn't move. `FLAGGED_GRACE_DAYS` (21) after it, the coffee leaves the site.
- **Not read in full, never published:** stored as `incomplete` or `unclear`, off the site.
- **Fetch failed, or almost no text:** stored data is left alone.
- **Not in this run's complete discovery:** delisted and dropped.

Every page is read on every run, so a better rule takes effect on the next one.

**Mass-delist guard** (issue #39): a clean-looking discovery that would drop more than half of a roaster's coffees (and at least 3) is more likely a redesign. The data is kept and the roaster reports `suspect`. `accept_delist_before` accepts a real change.

**Price history:** `data/price_history.csv` gets a row when a price is new or changed. `correction` is `1` where the old AI extraction had recorded another price, so the site doesn't report it as a price change.

**Quality history:** `data/quality_history.csv` gets a row when a roaster's counts change: coffees read in that run, flagged, incomplete, unclear, and each missing fact. The site never reads it.

## Flagged coffees

`build_flagged_report()` lists every flagged page. `scrape.yml` opens it as one "Flagged coffees" issue per run and closes the previous one. Pages flagged for the first time come first; the rest are folded. Fixing them: [`docs/improving-extraction-rules.md`](./docs/improving-extraction-rules.md).

## Politeness and limits

Up to 6 roasters run at once. One roaster's pages are fetched one at a time, 1 s apart (0.3 s for listings), one request per product. A roaster that takes over 25 minutes is `failed` and keeps its data. Roasters that end up `failed` get one second try after all the others, because most were throttled early in the run. Shoptet shops sometimes answer GitHub's servers with HTTP 403; nothing in the scraper can fix that.
