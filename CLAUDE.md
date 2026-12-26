# Slovak Coffee Map

Daily-scraped catalogue of coffees available on the Slovak market, scraped from roaster websites, stored as JSON, and published via GitHub Pages (plain Astro, custom layout — see [issue #82](https://github.com/peterhadac/scm/issues/82)/[#121](https://github.com/peterhadac/scm/issues/121)).

> See [`Architecture.md`](./Architecture.md) for the full scraping pipeline: crawl4ai-based per-product discovery, hash-gated extraction, and normalization into the `data/products.yaml` artifact below.

## Architecture

```
roasters.yaml          ← seed list of roasters + per-site scraper overrides + slug/metadata
other-roasters.yaml    ← Slovak roasteries we don't scrape (name, city, optional url), only for the map page; the scraper never reads it
scraper/
  scrape.py            ← main entrypoint: crawl4ai discover → hash-gate → AI extract → normalize/validate → products.yaml
  rules.py             ← reads a product page with fixed rules, no AI (not used by the scrape yet, see below)
  compare_rules.py     ← report: what rules.py reads vs what data/products.yaml stores
  fixtures/            ← trimmed real shop pages for test_rules.py
  pyproject.toml       ← uv project: runtime deps + pytest dev dep
  uv.lock              ← pinned lockfile
data/
  products.yaml        ← per-product intermediate: fields, page_hash, status, packaging (see Architecture.md)
  scrape_status.yaml    ← per-roaster health: status + consecutive_non_ok streak, committed alongside products.yaml (see "Observability" below)
  price_history.csv     ← append-only price time series (issue #41): one row per (date, roaster, url, weight_g, variant, roast_type), `roast_type` set only for a URL split into several roast types, appended only when that tier's price is new or changed; a no-change run appends nothing
src/
  layouts/Layout.astro   ← page shell: header island + main + footer, plus the non-UI inline scripts (theme pre-paint, lang persistence, analytics)
  pages/coffees.mdx      ← (removed) — coffees.mdx etc. now hand-written .astro pages, see "Astro Site" below
  content/docs/          ← MDX for about-data only
  components/ui/*.tsx    ← shadcn/ui components (installed by the shadcn CLI; ours to edit)
  components/SiteHeader.tsx ← header island: search, theme toggle, main menu (a Sheet at every width)
  components/CoffeeTable.astro  ← build-time half of the table: selects rows, computes summary/best value, localizes labels
  components/CoffeeTableIsland.tsx ← hydrated table UI: search, filters, sorting, shadcn Table
  lib/coffees.ts       ← build-time data layer: reads data/products.yaml + roasters.yaml, flattens to table rows
  lib/i18n.ts           ← EN/SK UI string table + origin/process/roast_type display-label maps
  lib/lang.ts           ← lang-from-URL-path helper (issue #121, replaces Starlight's locale routing)
  lib/nav.ts            ← header nav data (EN/SK label pairs + hrefs)
astro.config.mjs       ← Astro config (site + base for project Pages; @astrojs/mdx + @astrojs/sitemap + @astrojs/react integrations)
package.json           ← astro, @astrojs/mdx, @astrojs/sitemap, @astrojs/react + react, cn (pnpm)
components.json        ← shadcn/ui CLI config (new-york style, @/ aliases → src/)
.github/workflows/
  scrape.yml           ← daily cron, commits products.yaml (its push does NOT trigger pages.yml — see below)
  pages.yml            ← build Astro + deploy to Pages on push to main / scrape.yml completion / manual
.gitignore             ← dist/, node_modules/, .astro/, __pycache__/, .venv/
```

## Data Schema

`data/products.yaml` (mapping of roaster `slug` → array of product entries)
is the sole scraped artifact — see [`Architecture.md`](./Architecture.md) for
the full pipeline and [`data/products.schema.yaml`](./data/products.schema.yaml)
for the validated shape. Each entry is one of:

- **`status: ok`** — `name`, `url`, `origin`, `roast_type`, and every
  `packaging` tier's `weight_g`/`price` are all non-null. `process` may
  still be `null` (many roasters don't publish it).
- **`status: incomplete`** — a genuine coffee product, but missing one of
  `origin`/`roast_type`/`weight_g`/`price` (listed in `missing_fields`).
  Excluded from the site until fixed; kept in `products.yaml` so hash-gating
  still applies — though an unchanged page is still re-extracted on up to
  `MAX_INCOMPLETE_REEXTRACTIONS` (3) later runs (tracked per entry as
  `reextract_attempts`, issue #36) so a flaky extraction self-heals; after
  that it hash-gates normally until the page changes.
- **`status: not_a_product`** — the discovered URL wasn't a single coffee
  product page.

Controlled vocabularies (translated to English at scrape time regardless of
source language):
- `process`: `washed` | `natural` | `honey` | `wet-hulled` | `anaerobic` |
  `carbonic-maceration` | `other` | `null`
- `roast_type`: `filter` | `espresso` | `nespresso` (Nespresso-compatible
  capsules) | `drip-bag` (single-serve drip bags) — never `null` on an `ok`
  entry. Set in this order: a capsule or drip-bag word in the name; a name
  that says exactly one of espresso or filter; the roaster's stated label on
  the page; the model; the category hint. Grind options (`"V60"`,
  `"Mletá na filter"`) never count. A product whose structured variants name
  different roasts becomes one entry per roast. An omni roast (the page says
  "omni", or its roast label names both, e.g. "Praženie: Espresso/Filter")
  is listed as both `filter` and `espresso`; a list of suitable brew methods
  is not an omni roast and takes the first method named.
- `origin`: an English country name, matched against
  [`data/coffee_origins.yaml`](./data/coffee_origins.yaml) — falls back to
  scanning the product name for a country mention when the site doesn't
  state one (e.g. `"brazil • doce citrus"` → `Brazil`). A product whose name
  marks it as a multi-origin blend (`"blend"` / `"zmes"` / `"mix"`) and that
  matches no single country gets the sentinel `"Blend"` instead of staying
  `null` — it genuinely has no one source country to report. Two or more
  countries in the stated origin, or in a name with a blend word, also give
  `"Blend"`. The model can
  also mark a blend explicitly (`blend: true` tool param, issue #91), which
  fills a missing origin with the sentinel — but never overrides a stated
  country.
- Blend entries (`origin: "Blend"`) additionally carry `blend: true` and,
  when the page lists component countries, `blend_origins` (canonical
  English names via the same alias table; unmatchable entries dropped, issue
  #91). Absent on single-origin coffees.

A `packaging` tier may also carry `variant`: a short, untranslated,
free-text label (not a controlled vocabulary) distinguishing it from
another tier that shares its `weight_g` for some reason other than roast
type — e.g. whole bean vs ground. Present only when a page genuinely sells
that weight in more than one form; absent on every other tier.

`price` is **EUR** as a JSON number with a `.` decimal. `last_seen` is the
date of the last successful scrape that included this item; it stops
advancing while the roaster is `failed`/`needs_js`.

The Astro build reads `data/products.yaml` + `roasters.yaml` directly at
build time (see `src/lib/coffees.ts`, used by
`src/components/CoffeeTable.astro`) and flattens each `ok`-status product's
packaging tiers into one row per `(weight, roast_type, variant)` — there is
no separate generated JSON file for the site to import.

## Roaster Config (`roasters.yaml`)

```yaml
roasters:
  - name: Kavoholik
    slug: kavoholik
    url: https://kavoholik.sk/
    scrape_url: https://kavoholik.sk/
    metadata:
      city: Bratislava
  - name: Coffeein
    slug: coffeein
    url: https://www.coffeein.sk/
    scrape_url: https://www.coffeein.sk/
    scraper: playwright   # opt-in for JS-heavy sites
    metadata:
      city: Šahy
  - name: Ready After
    slug: ready-after
    url: https://www.readyafter.sk/
    scrape_url: https://www.readyafter.sk/
    roast_type_urls:   # site never states roast_type on the product page itself
      espresso: https://www.readyafter.sk/espresso-zmesi/
      filter: https://www.readyafter.sk/kava-filter/
    metadata:
      city: Bošany
```

(See the real [`roasters.yaml`](./roasters.yaml) ~30 lines below this file for the full, current list — this snippet only illustrates the optional keys.)

Every entry is validated against [`roasters.schema.yaml`](./roasters.schema.yaml) (via `jsonschema.validate` in `load_roasters()`, `scraper/scrape.py`) — a malformed entry raises immediately rather than being scraped with bad config. `slug` is the stable key `data/products.yaml` is keyed on (lowercase-kebab of the name). `url` is the roaster's canonical site link; `scrape_url` is the discovery entry point the scraper crawls for product links — usually the same page, but point it at the actual shop/listing page when the homepage doesn't link to every product. `metadata.city` (the roaster's Slovak town/city) is **required** — it's not read by the scraper itself, but the roaster map (`src/components/RoasterMap.astro` / `src/lib/mapData.ts`) needs it to place every roaster; a roaster missing it used to silently fall into the map's "not on the map yet" list instead of failing the scrape run (issue: `roasters.yaml` accumulated 16 such roasters before the schema made it required). If the city isn't already in `CITY_COORDS` (`src/lib/mapData.ts`), add its coordinates there too. Add `scraper: playwright` to any roaster that requires JavaScript rendering (selects crawl4ai's browser-backed crawler instead of the HTTP one). `roast_type_urls` (optional, mapping of `roast_type` value → category URL, e.g. `{espresso: <url>, filter: <url>}` — `nespresso`/`drip-bag` keys work too) is for sites (Shopify collections, Shoptet category pages) that only reveal a product's roast type through which category page links to it, never on the product page itself — the scraper crawls each configured category and uses it as a last-resort `roast_type` fallback (see `discover_roast_type_hints()` in `scraper/scrape.py`).

More optional keys:

- `selectors` (`name`, `price`, `weight`): CSS selectors for `scraper/rules.py`, for a shop no shared rule can read. Each must match the element holding only that fact.
- `extra_scrape_urls` (list): further listing pages whose product links are unioned with `scrape_url`'s, for a site with no single page that lists every coffee. If any of them can't be read, the run is `partial`.
- `accept_delist_before` (quoted `"YYYY-MM-DD"`): one-off acceptance of a real catalogue change that the mass-delist guard keeps reporting as `suspect`. Entries last seen before that date no longer count towards the guard, so they are dropped. First check that the old URLs are really gone and that discovery finds the current catalogue (Kaffa's `suspect` turned out to be a listing that showed only 12 products). Remove the key after one good run.

## Scraper (`scraper/scrape.py`)

Full design in [`Architecture.md`](./Architecture.md). Summary:

1. Load `roasters.yaml`.
2. Per roaster, **discover** product URLs from the listing page(s) via crawl4ai's `prefetch=True` mode (cheap — no LLM call), following pagination by hand.
3. Per discovered URL, fetch via crawl4ai (markdown output), hash it, and **skip the LLM call** if the hash matches what's already stored for that URL in `data/products.yaml`. Otherwise call the model (tool call left optional, not forced, so it can decline non-product pages) to extract `name`/`origin`/`process`/`roast_type`/`packaging` (multi-weight; `"3 x 200g"` counts as 600 g).
4. Diff this run's discovered URLs against `data/products.yaml`'s existing entries for that roaster — anything missing is genuinely delisted and gets dropped; anything new gets fetched. This diff only runs when discovery for that roaster completed cleanly (see `partial` below) — an incomplete discovery pass must never be read as "everything not rediscovered is gone".
5. Write a `scrape_status` summary (logged to stdout; not stored in either file).

### Scrape status values (per product, in `data/products.yaml`)
- `ok` — extracted a name and ≥1 valid price/weight tier
- `not_a_product` — discovered link wasn't actually a single coffee product page (cached so it isn't re-sent to the model until the page or `SCHEMA_VERSION` changes; the model's reason is logged as `declined:`)
- A stored `ok`/`incomplete` entry whose name fails `is_coffee()` (chocolate, tea, cascara, equipment) becomes `not_a_product` at the start of each roaster run, even if the model declines. Names that only mention a flavour (e.g. "s čokoládou") are kept.
- A fetch failure or JS-rendered-looking page leaves the existing entry untouched (no status overwrite, `last_seen` doesn't advance)

### Roaster-level scrape statuses (`scrape_status` summary)
Distinct from the per-product statuses above — one of these is reported per roaster in the stdout summary, and returned by `process_roaster()`/`discover_product_urls()`:
- `ok` — listing discovery completed cleanly (no fetch failure, no `MAX_PAGES` cap hit) and every entry not rediscovered this run is genuinely delisted and dropped.
- `failed` — the listing page itself couldn't be fetched, or the roaster crashed or ran past `ROASTER_TIMEOUT_SECONDS` (25 min); existing entries untouched.
- `needs_js` — the listing page looks JS-rendered (or a successful crawl found zero product links despite prior data existing); existing entries untouched.
- `partial` — listing discovery started but didn't finish: either a fetch on page 2+ of pagination failed (`failed_midway`), or pagination hit the `MAX_PAGES` cap (currently 30) while a further page was still linked (`capped`) — both logged as a warning by `discover_product_urls()`. Products freshly (re)discovered this run are still processed normally; any prior entry whose URL wasn't rediscovered is **preserved as-is** (no `last_seen`/`page_hash` change) rather than dropped, since it may simply live on a listing page this run never reached (issue #22).
- `suspect` — discovery looked clean but would have dropped most of the roaster's known-good products in one run (more than `MASS_DELIST_GUARD_FRACTION` (50%) of `ok`/`incomplete` priors, and at least `MASS_DELIST_GUARD_MIN_DROPPED` (3) of them) — far more likely a site redesign that still parses as a listing than a real catalogue wipeout (issue #39). Prior entries are preserved exactly like a `partial` run; only `ok`/`incomplete` priors count, so a mass drop of `not_a_product` noise (e.g. after a discovery-filter tightening) doesn't trip it. A verified real change is accepted per roaster with `accept_delist_before` (see Roaster Config).

### Observability (`data/scrape_status.yaml`)

The roaster-level statuses above are deliberately silent, by-design
degradations (stale data kept, `last_seen` frozen, exit code still 0) — but
nothing escalated them, so a roaster that quietly broke months ago just
faded from the table with no one told (issue #28). `run()` closes that gap
in three ways, all driven by `data/scrape_status.yaml` — a mapping of
roaster `slug` → `{name, status, last_run, consecutive_non_ok}` written at
the end of every run (via `load_scrape_status`/`build_scrape_status_records`/
`save_scrape_status`, same `yaml.safe_dump(..., sort_keys=True)` style as
`products.yaml`). `consecutive_non_ok` increments on any non-`"ok"`
roaster-level status and resets to `0` the moment a roaster comes back
`"ok"`; a roaster not processed this run (e.g. `--only`) keeps its prior
record untouched — the streak only means something for runs that actually
happened.

1. **`::warning::` annotations** (`emit_warning_annotations()`) — one GitHub
   Actions workflow-command line per non-`"ok"` roaster, printed to stdout.
   Picked up by the Actions runner and surfaced in the run's checks UI; a
   harmless stdout line everywhere else.
2. **`$GITHUB_STEP_SUMMARY` table** (`write_github_step_summary()`) — a
   Markdown roaster/status/note table appended to the step summary file, so
   non-ok roasters show up on the run's summary page at a glance. No-op
   (doesn't error) when `GITHUB_STEP_SUMMARY` isn't set, e.g. running
   locally.
3. **Escalation** (`escalate_repeated_failures()`) — prints a distinct
   `::error::` annotation for any roaster whose `consecutive_non_ok` has
   reached `CONSECUTIVE_NON_OK_ALERT_THRESHOLD` (3). The scraper itself only
   annotates — it has no `GITHUB_TOKEN`; `scrape.yml`'s "Escalate roasters
   non-ok for 3+ consecutive runs" step reads the freshly-written
   `data/scrape_status.yaml` after the scraper runs and opens (or comments
   on, to avoid duplicate spam) a `gh issue` titled `Roaster health: <name>`
   for each one.

### Extraction rules (`scraper/rules.py`, replacing the LLM)

Extraction is moving off AI ([ADR 0001](./docs/adr/0001-no-ai-in-extraction.md); terms in [`GLOSSARY.md`](./GLOSSARY.md)). The scrape still uses the LLM below until the switch-over PR; the daily `scrape.yml` schedule is disabled on GitHub until then.

- `read_page()` returns `coffee`, `not_a_product` or `unclear`, plus `gaps` (facts the page doesn't state). It never guesses a fact, and a page that contradicts itself (name says Colombia, origin row says Mexico) is a gap too. Normalizing is still `normalize_products()`.
- Shared rules cover WooCommerce, Shoptet, Upgates, Shopify, PrestaShop, JSON-LD, microdata and "label: value" text. A shop none of them can read gets `selectors` in `roasters.yaml`.
- **A coffee is flagged or read wrong, or you are changing a rule:** follow [`docs/improving-extraction-rules.md`](./docs/improving-extraction-rules.md).

### LLM extraction (OpenRouter)
One call per product page's markdown via [OpenRouter](https://openrouter.ai/)'s OpenAI-compatible `/chat/completions` endpoint (`openai` SDK pointed at `base_url="https://openrouter.ai/api/v1"`), model `google/gemini-3.1-flash-lite` with fallback to `google/gemini-2.5-flash-lite` (ordered `MODELS` list, issue #42 — a model-level 404/400 moves to the next model immediately, transient errors retry first; override via the `OPENROUTER_MODELS` env var, comma-separated). The `extract_product` tool (OpenAI function-calling shape: `{"type": "function", "function": {...}}`) is available but not forced — this lets the model decline (plain text reply, no tool call) when a discovered URL turns out to be a category page, the homepage, or something that isn't coffee, rather than fabricating a product from whatever's on the page. The request and the response parser must use the same format: a JSON object written as reply text is an `ExtractionFailed`, never a decline.

Failures are handled at three levels:
- **One page** (`ExtractionFailed`): empty, truncated, malformed or nameless reply, the provider refusing that page (an HTTP 403 that doesn't name a spent budget), or the API call failing after retries. Prior entries are kept and nothing is cached.
- **Access refused** (`LLMAccessError`, HTTP 401/402, or a 403 whose `error.metadata.limit_source` names a spent budget): no retries; the whole run aborts with a non-zero exit.
- **Most extractions failed** (more than `EXTRACTION_FAILURE_MAX_FRACTION` of at least `EXTRACTION_FAILURE_MIN_ATTEMPTS`): the run finishes, then exits non-zero.

Every failure logs OpenRouter's own message plus an allowlist of `error.metadata` fields (`_describe_llm_error`). Never log the raw error body: Actions logs are public and it can contain account identifiers.

## GitHub Actions

### `scrape.yml` — daily data refresh

```yaml
on:
  schedule:
    - cron: '0 8 * * *'   # daily, 8am UTC
  workflow_dispatch:        # manual trigger for testing

permissions:
  contents: write           # default GITHUB_TOKEN is read-only; needed to push
  issues: write              # for the escalation step below (issue #28)
```

Steps: checkout → `setup-uv` → `uv sync --directory scraper` → `crawl4ai-setup` (installs Playwright/Patchright browsers) → **LLM canary** (`scrape.py --canary`) → run scraper → **escalate roasters non-ok for 3+ consecutive runs** → commit `data/products.yaml` + `data/scrape_status.yaml` + `data/price_history.csv` → push.

- The canary (issue #62) extracts one fixture page with the same key and models as the scrape. If it or the scraper exits non-zero, the job fails and the later steps are skipped, so a broken run never commits data or opens issues.
- The escalation step (issue #28) reads `data/scrape_status.yaml` (just
  written by the scraper) with a small inline Python snippet, and for every
  roaster whose `consecutive_non_ok >= 3` uses the `gh` CLI (preinstalled on
  `ubuntu-latest`, authenticated via `${{ github.token }}`) to search for an
  open issue titled `Roaster health: <name>` — commenting on it if found,
  creating it otherwise, so a persistently-broken roaster doesn't spam a new
  issue every run.
- Guard the commit so a no-change run doesn't fail the job — all scraped
  artifacts are staged **first** and then diffed staged (a plain `git diff`
  never sees a brand-new untracked artifact, e.g. the first-ever
  `scrape_status.yaml`/`price_history.csv`), so any one of them changing
  triggers a commit; `price_history.csv` is `git add`ed behind an existence
  guard since it only appears once the first run with an `ok` product has
  happened.
- **The push to `main` does NOT trigger `pages.yml`** — a push made with the default `GITHUB_TOKEN` (which `actions/checkout` uses here) doesn't fire other workflows' `on: push`, to prevent recursive runs. `pages.yml` instead listens for `scrape.yml`'s completion via `workflow_run` (see below). Ordinary human pushes to `main` are unaffected and still trigger `pages.yml` normally.

### `pages.yml` — build & deploy (Astro is **not** auto-built by Pages)

Unlike Jekyll, GitHub Pages does not build Astro for you. A workflow must run `astro build` and deploy `dist/`.

```yaml
on:
  push:
    branches: [main]
  # GITHUB_TOKEN-authenticated pushes (like scrape.yml's data commits) don't
  # trigger on:push workflows — this workflow_run trigger closes that gap.
  workflow_run:
    workflows: ["Scrape coffee data"]   # must match scrape.yml's `name:`
    types: [completed]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write
```

The `build` job additionally guards `if: github.event_name != 'workflow_run' || github.event.workflow_run.conclusion == 'success'`, so a failed/cancelled scrape run doesn't trigger a pointless (or stale) rebuild.

Steps: checkout → setup-node → `npm ci` → `npm run build` → `actions/upload-pages-artifact` (path `dist/`) → `actions/deploy-pages`. Set Pages source to "GitHub Actions" in repo settings.

## Astro Site (custom layout, no Starlight)

Originally built on [Starlight](https://starlight.astro.build/) (a docs
framework); dropped in favor of a hand-rolled `Layout.astro` (issue #82 →
#121, Phase A) since a filterable data table plus a handful of content
pages don't need a docs-site shell. Every page renders through
`src/layouts/Layout.astro` — header/nav/language-switcher/theme-toggle/
footer. React is available only as the runtime for shadcn/ui components
(see "UI components" below).

- **UI components — shadcn/ui only** (binding, see `PRODUCT.md`): every UI
  element comes from shadcn/ui. Install upstream components with
  `npx shadcn@latest add <name>` (config in `components.json`, style
  `new-york`, React via `@astrojs/react`), which writes
  `src/components/ui/<name>.tsx`. Those files are ours to edit (shadcn's
  model): local changes so far are the Badge process variants
  (`washed`/`honey`/`natural`/`process`, drawn as trail marks), display-face CardTitle/SheetTitle, `text-link` on the `link` variants, and
  `containerClassName` props on Table and NativeSelect, no checkbox-cell padding rule on Table. Upstream components
  import `cn` from the `cn` npm package (shadcn's clsx + tailwind-merge
  replacement); `src/lib/utils.ts` re-exports it. Icons are `lucide-react`.
  - **Static by default**: a shadcn component used in an `.astro` file
    without a `client:*` directive renders to plain HTML and ships no JS.
    Six islands hydrate: `SiteHeader` (every page),
    `FilterRecipe` (the recipe finder), `CoffeeTableIsland` (the table pages),
    `RoasterMapIsland` (map page), `RidgeWalk` (homepage,
    `client:visible`) and `BrewTimer` (brew pages, `client:visible`).
  - **`asChild` doesn't cross the Astro→React boundary**: Astro wraps
    slotted children in its own element, so Radix `Slot` never reaches the
    `<a>`. In `.astro` files style links with
    `class={cn(buttonVariants({...}), ...)}` instead of
    `<Button asChild><a/></Button>`; `asChild` is fine inside `.tsx`.
  - **Shared pieces of our own**, used instead of repeating their classes:
    `Signpost.astro` (every link plate; `tone`, `direction`, `size`),
    `SignpostPole.astro` (the pole plates hang on), `TextLink.tsx` (every
    link in running text; adds the new-tab attributes for other sites) and
    the `full-bleed` utility in `tailwind.css` (a band as wide as the screen).
  - **Page shell** (`Layout.astro`, all from `NAV` in `src/lib/nav.ts`):
    `Breadcrumbs.tsx` on every page but the homepage and 404 (trail from
    `breadcrumbs()`; pass `crumb` to Layout when the title is too long for it)
    and `SiteFooter.astro`, dark in both themes through `.spruce-ground`.
  - **From 21st.dev**, adapted: `ui/map.tsx` (mapcn, on MapLibre), `ui/comparison-table.tsx` and the histogram in
    `PriceRuler.tsx`. The filters, search, timer, sparkline, menu, breadcrumb and footer follow 21st
    designs but are built from shadcn parts.
  - **Composite components that need JSX logic** (e.g. a mapped table) go
    in their own `.tsx` file (`DigestTable.tsx`, `mdxComponents.tsx`):
    `.astro` frontmatter can't contain JSX.
  - **MDX**: about-data passes `components={mdxComponents}` to
    `<Content />`, so Markdown tables render as shadcn Table, and wrap it in
    `.prose-scm` for long-form typography.
  - Never accept shadcn CLI edits that add its default neutral palette to
    `tailwind.css`; every colour role there maps to `Design.md`.

- **Motion — transitions.dev only** (binding, set by the owner 2026-12-24):
  every transition comes from <https://transitions.dev/library.html>, adapted
  in `src/styles/transitions.css`. Any new or changed UI uses the matching
  recipe; the list of what is used where is in `Design.md` ("Motion").
  shadcn CLI output arrives with `animate-in`/`transition-all` classes:
  replace them with the recipe.

- **Pages** (`src/pages/` + `src/pages/sk/` mirrors; routes are thin, the
  layout lives in a component that takes `lang`):
  - `coffees/*.astro` and `origins/[slug].astro`: `CoffeeTable.astro` with a `title`. It
    renders `CoffeeKinds.astro` (category links) and the island, which draws
    the h1, the country outline and `PriceRuler.tsx` (a shadcn Slider that
    filters by price per 100 g) above the table. Rows come from
    `selectCoffees()` (`src/lib/coffees.ts`).
  - `drinks/[slug].astro`: `DrinkPage.astro`, data in `src/lib/drinks.ts`.
    Drink and brew pages share `RecipeBuild.astro`: a three.js drawing that
    stays put and is poured by scrolling. Its script turns the scroll into one
    number (0 to 1) per step; `src/lib/recipeScene.ts` derives every position
    from those and renders only when they change. three.js (about 150 KB
    gzipped) loads only on these pages, after the text; without WebGL the
    drawing is hidden. A new recipe, or a new step in one, needs its drawing
    there, or that page shows none.
    `prep` in `recipes.ts` splits a brew method's first step in two for the
    drawing only (rinse, then coffee); the timer keeps `steps`.
  - `brew-methods/[method].astro`: `BrewPage.astro`, data in
    `src/lib/recipes.ts`; `times` there drives `BrewTimer.tsx` (absent for
    cold brew), and its `pours` set how high the water stands.
    The timer asks for the number of cups first (`servings` rows up to
    `times.maxCups`), scales every amount to it, and shows the method's steps
    beside the clock with the current one marked.
  - `filter-recipe.astro`: `FilterRecipePage.astro` with the hydrated
    `FilterRecipe.tsx`; every number and its source is in
    `src/lib/filterRecipe.ts`, and it feeds `BrewTimer.tsx`.
  - `this-week.astro` (`WeeklyDigest.astro`): price changes on one signpost,
    one plate per coffee (`changesByCoffee()` in `src/lib/digest.ts` joins its
    bag sizes; a coffee sold in both roasts counts once). When no shop was read inside the
    window it says so and shows the last week that was checked.
  - `stats.astro` (`StatsView.astro`), `ai-coffee.astro` (`AiPicker.astro`),
    `origins/index.astro`.
  - `map.astro` (`RoasterMap.astro`): every roaster, scraped (`roasters.yaml`)
    or not (`other-roasters.yaml`), as a list by town and as
    `RoasterMapIsland.tsx`: one numbered dot per town (yellow if we scrape
    anyone there) on [OpenFreeMap](https://openfreemap.org/) tiles, no key
    needed. `src/lib/spread.ts` keeps dots from covering each other.
  - `about-data.astro` is the only page still written in MDX
    (`src/content/docs/**/about-data.mdx`, schema in `src/content.config.ts`),
    with `FieldSpecimen.astro` showing one real record.
- **Theme**: `src/styles/tailwind.css` is the single source of design
  tokens: shadcn's semantic roles (`--background`, `--primary`, `--muted`,
  `--border`, …) with explicit light and dark values from `Design.md`'s
  signpost palette, plus `--link`/`--ring` (trail blue, since yellow is
  unreadable on white). It also holds
  the two brand shapes, `.signpost` (link plates) and `.trail-mark` (process
  marks). `custom.css` only self-hosts Sofia Sans and Sofia Sans Extra
  Condensed. Preflight is on; `.prose-scm` (components layer,
  zero-specificity `:where()`) styles long-form content and is opt-in by
  class so it can't leak into components.
- **Homepage**: `HomePage.astro` renders both languages: `HomeHero.astro`
  (Slovakia drawn at build time by `src/lib/slovakia.ts`; each town dot links
  to `/map/#<town>`), `RidgeWalk.tsx` (hydrated on scroll: every bag
  as one step of a price-per-100 g ridge, walked with a shadcn Slider),
  `PriceSigns.astro` (a signpost with the lowest price per category; both
  skip probable scrape errors via `coffeesByPrice()`), and
  `OriginList.astro` (shared with the origins page).
- **Data source**: `src/lib/coffees.ts` reads `data/products.yaml` +
  `roasters.yaml` directly at build time (via `js-yaml`) and flattens them
  into table rows consumed by `CoffeeTable.astro`, which hands them to the
  island as props — no separate generated
  JSON file, and local dev uses the same real data. A new scrape requires a
  rebuild (handled by `pages.yml`).
- **`astro.config.mjs`**: set `site: 'https://<user>.github.io'` and
  `base: '/scm'` for a project Pages site, or links 404. Integrations are
  `@astrojs/mdx` (content-collection MDX), `@astrojs/sitemap` (bundled
  automatically by Starlight before; now explicit), and `@astrojs/react`
  (shadcn/ui components).
- **UI**: filterable/sortable table (`CoffeeTableIsland.tsx`)
  - One row per coffee (product URL), shown at its cheapest pack per 100 g
    ("from €3.89"); weight, price and sorting all describe that pack. An
    "N options" button under the name opens a Popover with every pack that
    matches the filters. `CoffeeTable.astro` still ships one entry per pack;
    `groupByCoffee()` in the island groups them after filtering, and the
    price limit applies to the cheapest pack
  - Header search (`SearchMenu.tsx`, ⌘K / Ctrl+K, every page): its code and
    `search.json` / `sk/search.json` (`src/lib/search.ts`) load on first open
  - Compare: tick up to 3 rows (`CompareTray.tsx`), then a sheet shows them,
    each at the pack its row shows, side by side with price history from `price_history.csv`
  - Search (diacritics-folded) + one `MultiSelect.tsx` (Popover + Command, any
    number of choices) per filter in the toolbar: roaster,
    origin, process, and roast (hidden on the roast-type pages; the decaf
    page, `decaf` prop (#306), keeps it since decafs come in every roast)
  - The "Decaf" badge (`.ct-decaf-tag`, the e2e hook) shows whether or not
    the coffee's process is known
  - Sort: any column header, defaulting to price per 100 g ascending (the
    product's core comparison); rows with no value for the sort column stay
    at the bottom either way
  - The row with the lowest €/100g carries a "Best value" badge and a light
    muted tint (only with 3+ coffees on the page); the price ruler above
    the table uses the same figures
  - Probable scrape errors (one product listing the same price for
    several different weights) still show, but with a "Price unclear"
    badge, a struck-through €/100g, an empty `data-per100g`, and sorting
    with the no-value rows; they never become "Best value" or the summary
    figure (`priceSuspects()` in `src/lib/coffees.ts`)
  - Rows show weight with units, the packaging variant's value (the
    "Option: value" prefix stripped; bare weights like "500g" dropped),
    and the roast type under the coffee name; on mobile the roaster,
    roast type and process fold into that line and the price cell stacks
    €/100g over price · weight
  - **Responsive (content-driven, not device-driven):** the full
    seven-column table needs ~1024px, so the `lg` breakpoint (not `md`)
    switches between it and the compact layout (meta line under the name,
    stacked €/100g · price · weight cell). Below `lg` the price column's
    header sorts by €/100g (its own column is hidden there), filters open
    in a bottom Sheet with a "Show N coffees" button instead of the toolbar,
    the per-row report flag is hidden, and form controls use 16px text so
    iOS doesn't zoom on focus. Short viewports (`short:` variant, max-height
    500px, e.g. phones in landscape) drop `position: sticky` from the
    header, toolbar and column headers. The header strip turns solid once
    the page scrolls.
  - Prices use `formatEur(amount, lang)` (`src/lib/i18n.ts`): "€3.00" in
    English, "3,00 €" in Slovak
  - `#result-count` is empty in the server HTML and filled after
    hydration; the e2e suite uses it as the "interactive" signal.
  - **Freshness is computed against the visitor's clock, not the build's**
    (a site whose scraper stops also stops rebuilding, so build-time ages
    would freeze at "fresh"). The island starts from the build timestamp
    (so server and client HTML match) and switches to `Date.now()` on
    hydration; `FreshnessBadge.astro` re-checks with a tiny inline script.
    - Data older than 8 days: the summary drops its pulsing "updated N days
      ago" and a one-line shadcn Alert above the toolbar says it instead.
    - **Stale rows** (issue #28, restored after #151 removed it): a row
      whose `last_seen` is over 21 days old gets a quiet clock icon beside
      its €/100g, with the date in a title and sr-only text; a line below the
      table explains it. While the whole table is overdue, only rows older than the
      last update get the clock.
  - Applied filters show as removable chips under the toolbar (on desktop
    only the price limit does: the filter buttons show their own value); the empty
    state names its cause (search, filters, or both) and offers Clear.
  - Accessibility: the table has an sr-only caption naming the sort;
    coffee links announce "(opens in a new tab)"; the per-row report flag
    is out of the tab order (screen readers still reach it, keyboard users
    have the footer's "Report a problem").
- **Internationalization (English + Slovak)**: fully custom (issue #121) —
  no framework i18n integration, since routing was already hand-managed
  via content collections and dynamic routes even under Starlight.
  `src/lib/lang.ts`'s `langFromPath()`/`localePath()` derive/rewrite the
  locale from the URL's `/sk` prefix; `src/lib/nav.ts` holds the nav data
  (EN/SK label pairs + hrefs) `Layout.astro` renders as the header nav.
  - **Content pages**: every page has a 1:1 mirror under `/sk/` (both the
    hand-written `.astro` pages and the `src/content/docs/sk/` MDX mirrors
    for about-data), with hand-written Slovak prose/labels.
  - **Coffee wording, English or Slovak:** use the term in
    [`GLOSSARY.md`](./GLOSSARY.md) before writing or translating site text; add a
    missing term there first.
  - **Table UI strings and data-field display translation**:
    `src/lib/i18n.ts` holds the EN/SK string table (`UI`) plus display-label
    maps for the controlled-vocabulary fields (`ORIGIN_LABELS`,
    `PROCESS_LABELS`, `ROAST_TYPE_LABELS`, keyed by the canonical English
    value from `data/products.yaml`). Components take an explicit `lang`
    prop from their page; `CoffeeTable.astro` localizes labels at build
    time and passes `lang` to the island. Only the
    *rendered* text changes with language — every
    `data-origin`/`data-process`/`data-roast` attribute (and the filter
    filter option **values**) stays the stable English key from
    `products.yaml`, so switching language never changes which rows match a
    filter. Coffee `name` and `roaster` are never translated — they're
    scraped proper nouns linking out to the roaster's own untranslated page.
  - **Persistence**: an inline script in `Layout.astro`'s `<head>` stores the
    chosen language in `localStorage` on first visit or on an explicit
    `.lang-switch` click, and redirects to that language's mirror of the
    current path on any other load if it doesn't already match — safe
    because every page has a 1:1 `/sk` counterpart, so the redirect is just
    a path-segment swap. (Writing on *every* load instead of just those two
    triggers was tried and breaks the switcher — the destination page would
    immediately read back its own just-visited language and bounce.)
- **Light/dark theme**: a three-state toggle (`auto` → `light` → `dark` →
  `auto`) in the `SiteHeader` island, persisted in `localStorage`
  (`scm-theme`) and applied via `data-theme` on `<html>`: absence of the
  attribute means "auto" (follows `prefers-color-scheme`). `tailwind.css`'s
  token blocks and its custom `dark` variant (used by `dark:` classes in
  shadcn components) both honour that contract. A pre-paint inline script
  in `<head>` applies any stored preference before first render (no
  flash).

## Brand & Design System

See [`Design.md`](./Design.md) — logo, colour palette, typography, motion, and spacing rules. All rules there are binding when writing UI code.

## Testing

`scraper/test_scrape.py` is a pytest suite covering the pure-function/parsing logic
(`normalize_product`, `extract_product`'s decline/failure contract, weight/price
parsing, WooCommerce/Shopify variation extraction, pagination, etc.) — no network
access or `OPENROUTER_API_KEY` needed. Run it with:

```bash
uv run --directory scraper pytest
```

`scraper/test_rules.py` covers the extraction rules against the pages in `scraper/fixtures/`.

Site-side, `e2e/coffee-table.spec.ts` is a Playwright smoke suite (issue #43)
covering the table island's client logic against the real built site: rows
render, the origin filter narrows to matching `data-origin` rows, the
default sort is €/100g ascending and the price header sorts and flips, and
the `/sk` locale filters on
the stable English keys. Run it with `pnpm build && pnpm test:e2e` (the
config's `webServer` starts `astro preview` on `dist/` itself; in an
automated agent session `astro preview` detaches into the background, so
start it yourself first and Playwright reuses it); CI runs it in
`.github/workflows/e2e.yml` on every PR, push to `main` and successful scrape
(a failure after a scrape opens or comments on an "E2E tests failing after
scrape" issue). Playwright artifacts (`test-results/`,
`playwright-report/`) are gitignored.

Any change to `scraper/scrape.py`'s extraction/normalization logic should come with
a matching test in `test_scrape.py`, and `pytest` should pass before opening a PR;
a behavior change in the table's filtering/sorting/i18n should keep
`pnpm test:e2e` passing the same way.

### Lighthouse budgets

The `lighthouse` job in `.github/workflows/e2e.yml` (issue #63) audits the built
`/scm/coffees/` page once on every PR and push to `main`, against the minimum
scores in [`.lighthouserc.json`](./.lighthouserc.json):

| Category | Minimum | Below it |
|---|---|---|
| Accessibility | 0.95 | The job fails |
| Performance, SEO | 0.90 | Warning only (performance varies between CI runs) |
| Best practices | none | Reported only |

- **Changing a budget:** edit `ci.assert.assertions`; `error` fails the job, `warn` doesn't.
- **A failed job doesn't stop a deploy:** `pages.yml` runs separately, and `main` has
  no branch protection, so check it before merging.
- **CI reports:** the job log links to each report on Lighthouse's public temporary
  storage, which deletes it after a few days.
- **Running it locally:** `pnpm build`, then `npx @lhci/cli@0.15.x collect` and
  `npx @lhci/cli@0.15.x assert`. Reports go to `.lighthouseci/` (gitignored). `autorun` also
  uploads the report publicly.

## Larger-feature planning (`docs/superpowers/`)

Multi-task features get a paired design spec + implementation plan under
`docs/superpowers/specs/` and `docs/superpowers/plans/` (e.g.
`2026-07-05-products-schema-migration-design.md` /
`-products-schema-migration.md`), written before implementation and referenced from
the eventual PR body. Not required for a small, single-file bug fix — reserve it for
changes that touch several files/behaviors together (a schema migration, a new CI
workflow, a new site section).

## Issue/PR conventions

- When a single PR or commit fixes **multiple** GitHub issues, repeat the closing
  keyword before every issue number on its own (`Fixes #10, Fixes #11, Fixes #12`),
  not a keyword followed by a comma-separated list (`Fixes #10, #11, #12`) — GitHub
  only auto-closes the issue immediately following the keyword, so the
  comma-separated form silently leaves the rest open even though the fix is merged.
  This has already caused stale "fixed but still open" issues once in this repo.
- Prefer one issue per PR where practical; when using worktrees to fix several
  issues in parallel, open one PR per worktree/issue rather than squashing them
  into a single branch — it keeps the "Fixes #N" auto-close working per-PR and
  keeps review scoped to one change.

## Environment Variables / Secrets

- `OPENROUTER_API_KEY` — required by scraper (OpenRouter, models `google/gemini-3.1-flash-lite` → `google/gemini-2.5-flash-lite` fallback), stored as GitHub Actions secret
- `OPENROUTER_MODELS` — optional comma-separated ordered override of the extraction model list (issue #42)
- `GOATCOUNTER_CODE` — optional GoatCounter site code (issue #56), stored as a GitHub Actions **repository variable** (not a secret) and passed to `pnpm build` by `pages.yml`. When unset (local dev, forks) the analytics scripts are simply not emitted. Enables pageviews + `out:<host><path>` outbound-click events on roaster links — the numbers behind referral conversations.

## Development

```bash
# Install scraper deps and set up Playwright/Patchright browsers
uv sync --directory scraper
uv run --directory scraper crawl4ai-setup
# (required even for the plain-HTTP crawler; definitely
# required to test any roaster with `scraper: playwright`)

# Run scraper locally
OPENROUTER_API_KEY=... uv run --directory scraper python scrape.py

# Serve site locally
pnpm install
pnpm dev             # astro dev server with live reload
```

## Which roasters belong on the site

Coffee roasted in Slovakia belongs on the site, whoever roasts it. A Slovak
brand whose coffee is roasted by another company stays in (e.g. Habesh Coffee,
roasted at Be:Café), placed in the brand's own town. Leave a brand out only when
its coffee is roasted abroad, or it has closed. This holds for both
`roasters.yaml` and `other-roasters.yaml`.

## Adding a New Roaster

1. Add entry to `roasters.yaml`, and delete the roaster from `other-roasters.yaml` if it is there (`name`, `slug`, `url`, `scrape_url`, and `metadata.city` — the roastery's Slovak town, required by [`roasters.schema.yaml`](./roasters.schema.yaml) so the roaster shows up on the map)
2. If `metadata.city` names a town not already in `CITY_COORDS` (`src/lib/mapData.ts`), add its coordinates there too
3. Run scraper locally to verify extraction works — this also validates the new entry against `roasters.schema.yaml`
4. If output is empty, add `scraper: playwright` and re-test
5. Commit `roasters.yaml` — next cron run picks it up
