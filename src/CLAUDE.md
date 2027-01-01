# The site (`src/`)

Rules for the Astro site. The data and test commands are in the root [`CLAUDE.md`](../CLAUDE.md),
workflows in [`.github/CLAUDE.md`](../.github/CLAUDE.md), visual rules in
[`Design.md`](../Design.md), product rules in [`PRODUCT.md`](../PRODUCT.md).

## Binding rules

`unit/conventions.spec.ts` checks what a search can find. A new rule like that goes there, named so that
the failure says what to do instead.

1. **Every UI element comes from shadcn/ui.** React is here only to run it. The custom-drawn
   exceptions are listed in `PRODUCT.md` ("Capabilities and Constraints").
2. **Every transition comes from [transitions.dev](https://transitions.dev/library.html)**, adapted
   in `styles/transitions.css`. New or changed UI uses the matching recipe; `Design.md` ("Motion")
   lists which one goes where. shadcn CLI output arrives with `animate-in`/`transition-all`
   classes: replace them with the recipe.
3. **Design tokens live only in `styles/tailwind.css`**, and every colour role there maps to
   `Design.md`. Never accept shadcn CLI edits that add its default neutral palette.
4. **Every page has a mirror at the same path under `pages/sk/`**, with hand-written Slovak. The
   language redirect relies on it. The only exceptions are `404.astro` (one page holds both
   languages) and the shared data files (`coffees.json`, `api/stats.json`, `llms.txt`, `ai/*.txt`).
   RSS has a route per language: `/digest.xml` and `/sk/digest.xml`.
5. **`data-origin`, `data-process`, `data-roast` and filter values stay the English keys** from
   `data/products.yaml`. Only the visible text is translated, so switching language never changes
   which rows match a filter. Coffee and roaster names are never translated;
   `tidyName()` only calms their capitals, for everything we publish.
6. **Coffee wording, English or Slovak:** use the term in [`GLOSSARY.md`](../GLOSSARY.md) before
   writing or translating site text; add a missing term there first.

## Components

- **Adding one:** `npx shadcn@latest add <name>` writes `components/ui/<name>.tsx`, which is then
  ours to edit. Import `cn` from the `cn` package, as upstream does (`lib/utils.ts` only serves the
  CLI's alias). Icons are `lucide-react`.
- **Adding one again overwrites our edits.** Besides the motion recipes, they are:
  - Badge: the process variants (`washed`, `honey`, `natural`, `process`), drawn as trail marks.
  - Badge and Button: the `link` variant uses the link colour, not yellow.
  - Every focus ring is `ring-ring`, not `ring-ring/50`: at half strength it has 2.2:1 contrast.
  - SheetTitle: the display face.
  - Checkbox: a plain button without Radix. The table has one per coffee, and Radix slowed it down.
    Disabled it is dashed, not faded.
  - Sheet: `closeLabel`, the close button's translated name.
  - RadioGroup: an item with children is a whole card.
  - Table: `containerClassName`, `containerId`, and no padding rule for checkbox cells.
  - NativeSelect: `containerClassName`. Slider: `thumbProps` (one per handle), and a touch moves
    it only on a sideways drag or a tap, so a swipe over it scrolls the page.
  - DropdownMenu: only the parts we use, the tick after the label, and `asChild` items keep it.
  - Button: the shape, sizes and disabled state of Shugar's Button (21st.dev).
  - Accordion: closed answers stay in the HTML, hidden by `t-accordion`.
  - `radar.tsx`, `magic-rings.tsx` and `light-rays.tsx` (unedited) are from React Bits; keep their licence notes.
  - `map.tsx`, `comparison-table.tsx`, `code-block.tsx` (all adapted from 21st.dev) and
    `sparkline.tsx` are not shadcn files.
- **Static by default:** without a `client:*` directive a component renders to plain HTML and ships
  no JS. Nine islands hydrate: `SiteHeader` (every page), `CoffeeTableIsland`, `FilterRecipe`,
  `RoasterMapIsland`, and, only once visible, `HomeFaq`, `BrewTimer` and the carousel's
  `MapRadar`, `RecipeRings` and `WeekRays`.
- **`asChild` doesn't work in `.astro` files:** Astro wraps slotted children, so Radix `Slot` never
  reaches the `<a>` and the link silently loses its classes. Style the link with
  `class={cn(buttonVariants({...}), ...)}` instead. In `.tsx` files `asChild` is fine.
- **`.astro` frontmatter can't contain JSX.** Markup built there goes in its own `.tsx` file, like
  `mdxComponents.tsx`. Mapping rows inside the template is fine.
- **Use our shared pieces** instead of repeating their classes: `Signpost.astro` (every link plate),
  `SignpostPole.astro` (the pole plates hang on), `TextLink.tsx` (every link in running text; opens
  other sites in a new tab) and the `full-bleed` utility (a band as wide as the screen).

## Pages

Routes are thin: the layout lives in a component that takes `lang`. Every page renders through
`layouts/Layout.astro`, which draws the header, category tabs, breadcrumbs and footer; the
menu, breadcrumbs and footer come from `NAV` in `lib/nav.ts`. Pass `crumb` to Layout when the title is too long for the breadcrumb.

**Search engines and link previews** (`Seo.astro`, drawn by Layout in every `<head>`)
- To describe a page with schema.org, pass Layout `jsonLd`, a list of plain objects without
  `@context`, as `origins/[slug].astro` does. `Seo.astro` adds them to the page's one JSON-LD script,
  next to the site name and breadcrumb it writes itself.
- State only what we know: no seller, stock, rating or review. We sell nothing. Keep lists short: the
  origin pages list 20 coffees and the number of all.
- A share image belongs to a kind of page, the first part of its path. Add its words to `lib/share.ts`,
  run `pnpm share-images` and commit `public/share/`; without one a page shows the homepage's.
- Never hard-code the site domain or deployment base path: addresses come from `site` and `base` in
  `astro.config.mjs`.
  In MDX, link to `/coffees/` and the base is added.

| Route | Component | Data |
|---|---|---|
| `index` | `HomePage.astro` | `lib/featuredRoasters.ts`, `lib/digest.ts`, `coffeesByPrice()` in `lib/coffees.ts` |
| `coffees/*`, `origins/[slug]` | `CoffeeTable.astro` | `selectCoffees()` in `lib/coffees.ts` |
| `origins/index` | `OriginsChoropleth.astro`, `OriginList.astro` | `lib/origins.ts`, `lib/originsMap.ts` |
| `drinks/index`, `drinks/[slug]` | `DrinkIndex.astro`, `DrinkPage.astro` | `lib/drinks.ts` |
| `brew-methods/index`, `brew-methods/[method]` | `BrewIndex.astro`, `BrewPage.astro` | `lib/recipes.ts` |
| `filter-recipe` | `FilterRecipePage.astro` | `lib/filterRecipe.ts` (every number and its source) |
| `this-week` | `WeeklyDigest.astro` | `lib/digest.ts` |
| `week/[week]`, `sk/week/[week]` | `WeeklyDigest.astro` | `data/weeks/*.json` |
| `map` | `RoasterMap.astro` | `lib/mapData.ts` |
| `stats` | `StatsView.astro` | `lib/stats.ts` |
| `ai-coffee` | `AiPicker.astro` | ChatGPT's daily `/ai/*.txt` lists and the skill's full `coffees.json` catalogue |
| `knowledge/index`, `knowledge/[slug]` | `KnowledgeIndex.astro`, `KnowledgePage.astro` | `GUIDES` in `lib/nav.ts`, `lib/photos.ts`, `content/docs/**/knowledge/*.mdx` |
| `about-data` | `content/docs/**/about-data.mdx` | `FieldSpecimen.astro` shows one real record |

- **Data is read at build time**, straight from `data/products.yaml` and `roasters.yaml`. There is
  no generated JSON in between, and a new scrape shows only after a rebuild.
- **AI picker:** keep each language's ChatGPT prompt in one string and derive its encoded URL and
  copied text from that string. The ChatGPT link is static and must work without JavaScript; the
  existing `Layout.astro` handler counts its outbound click by host and path, without the query.
  ChatGPT uses the four short daily lists (one cheapest fitting coffee per roaster); the skill
  command reads the full catalogue. Tests inspect the ChatGPT URL but never open ChatGPT.
- **Shop text for AI assistants:** clean it through `cleanAiText()` before writing it to an AI
  output. Remove control and invisible characters, normalize whitespace, replace `|` with `/`,
  and limit coffee names to 120 characters. Leave pre-orders out of lists that promise coffee in stock.
- **Home:** `HomeCarousel.astro` (a scroller that snaps, plus a small script; five slides, and the week's
  only when a price moved; the pictures in `public/carousel/` are drawn by `pnpm carousel` from the three.js
  scenes in `scripts/carousel.html`), `RoasterWall.astro`, the price signs, `HomeGuides.astro`, `HomeFaq.tsx`.
  `PriceSigns.astro` is plain plates until you scroll near; then `lib/signpostScene.ts` (three.js) draws the
  hiking post before Kriváň and Veľký Choč (outlines traced from photos, `PEAKS`), and the same links lie over its plates as clear panes.
  **The roaster row ("Roasters" / "Pražiarne") never shows a roaster we don't scrape, and shows only
  original logos:** the file from the roaster's own site, never recoloured, inverted, redrawn or replaced
  by the name, always on white. The one exception is Grand Roastery's white logo, shown in black (`invert`). No original logo, no place in the row. `lib/featuredRoasters.ts` lists the ones the owner
  chose, their logos are in `public/logos/`, and one missing from `roasters.yaml` is left out. The answers repeat our guides: change both. The price signs skip probable scrape errors through `coffeesByPrice()`, and sets through `isSet()`.
- **Drink and brew drawings:** both pages share `RecipeBuild.astro`, a three.js drawing that stays put
  and is poured by scrolling. Its script turns the scroll into one number (0 to 1) per step;
  `lib/recipeScene.ts` derives every position from those and renders only when they change. three.js
  (about 150 KB gzipped) loads only on these pages, after the text; without WebGL the drawing is
  hidden. A new recipe, or a new step in one, needs its drawing there, or that page shows none.
  `prep` in `lib/recipes.ts` splits a brew method's first step in two for the drawing only (rinse,
  then coffee); the timer keeps `steps`.
- **Brew methods:** `times` drives `BrewTimer.tsx` (cold brew has none), and its `pours` set how
  high the water stands. The timer asks for the number of cups first (`servings` rows up to
  `times.maxCups`), scales every amount to it, and marks the current step. The recipe finder feeds
  the same timer.
- **This week:** one plate per coffee; `changesByCoffee()` joins its bag sizes, and a coffee sold in
  both roasts counts once. A coffee is new only at a roaster we read before the week began, and not
  when at least five and over 30% of the roaster's coffees are new at once: then we could read its shop again. The page
  says when others were left out. When no shop has been read in the last 7 days, the page says so and shows the
  last week that was checked. Finished-week pages and both RSS feeds read only saved
  `data/weeks/*.json` snapshots; missing or empty folders add no routes or items. They start at ISO week
  2026-53 and never include the running week. Each feed contains at most ten saved weeks, one item per week.
- **Tip ribbon:** `TipRibbon.tsx` asks for a tip on Ko-fi, below the table and on This week.
- **Stats:** counts each coffee once, by URL, except by roast, where one sold in both counts in both.
  Fields of `/api/stats.json` keep their meaning: outside readers use them. Add new ones instead.
- **Map:** the towns in the list run from A to Z by Slovak rules, the dots from west to east for the Tab key. The
  towns start folded (`<details>`), but for the one in the address. Every roaster, from `roasters.yaml` and `other-roasters.yaml`, as a list by town and as
  one numbered dot per town. Tiles come from [OpenFreeMap](https://openfreemap.org/), which needs no
  key. `lib/spread.ts` keeps dots from covering each other. Its `gather()`
  groups near towns while the whole country is phone-sized (`GROUP_BELOW_ZOOM`); pressing a group
  zooms to its towns.
- **Section front pages** (`PageList.astro`): drinks and brew methods show their own 3D drawing, from
  `pnpm drawings`; run it after changing `recipeScene.ts`. Guides show their photo.
- **Photos** (`lib/photos.ts`, files in `src/assets/photos/`, 1920 px wide): one per guide, shown on the guide, in the
  list of guides and, for four of them, on the homepage (`HomeGuides.astro`). Astro makes the smaller WebP sizes. Take only
  free Unsplash photos, never Unsplash+, and give the author and the photo's page.
- **Knowledge base:** a new guide is one menu item in `lib/nav.ts` (its place there is its place in the
  reading order), one photo in `lib/photos.ts` and one MDX file per language, with the day its text last changed in `updated`. Link to live coffees with a filtered address, such as
  `/coffees/?process=washed`.
- **About the data** and the knowledge base are the MDX pages. They pass `components={mdxComponents}` to `<Content />`,
  so Markdown tables render as shadcn Table.

## Header

Three rows on every page. The first two are `SiteHeader.tsx`, the third is `CategoryTabs.astro`.

- **Top line:** how fresh the prices are and how much we list (`catalogueSummary()`), two links, and the
  theme and language menus. Phones show only the freshness and the menus. The language menu's link keeps the class `lang-switch`,
  which the script in `Layout.astro` listens for.
- **Main line** (`.site-header`): logo, search, Support and Menu. Only this line is sticky. Below 51rem
  the search has its own row and only that row stays in view, through a negative `top`.
  `--site-header-h` is the height that stays in view.
- **Menu:** four page links, then four one-at-a-time, collapsible groups. On load, the group for the
  current page is open, including descendant pages found by `breadcrumbs()`; the homepage and the
  four page links have no group open. The side panel is 26rem wide from `sm`, and closed group links
  stay in the HTML through `AccordionContent`'s `forceMount`.
- **Search** (`SiteSearch.tsx`): suggestions from `suggest()` in `lib/suggest.ts`. `search.json` loads
  the first time the field gets focus. Coffees come one per roaster first. Nothing is marked until the visitor
  does it. Enter opens the marked suggestion. With none marked it does what the button does (the form's submit): open
  `/coffees/?q=…` or, when no coffee is suggested, the first suggestion, which is then always our own page.
  Coffees are also found by the `BREWING_WORDS` of their roast ("V60", "moka"), after those with the word in
  their name. The button also works without JavaScript.
- **Category tabs:** links to the coffee pages, and in a nav of their own ("Guides") to Drinks, Brew methods
  and the Knowledge base. An origin's page marks "By origin". A category with fewer than 10 coffees has a tab
  only on its own page. This week and Map follow By origin only while the top bar is too narrow (48rem) to
  show them. A press on another coffee page's tab adds the chosen pack size (`size`) and the view (`show`) from the
  address to its link, and nothing else: the other filters belong to one question.

## Coffee table

`CoffeeTable.astro` is the build-time half: it picks the rows, finds the lowest price and translates
labels. `CoffeeTableIsland.tsx` is
the hydrated half: state, title, price ruler, column headers. It draws `CoffeeTableToolbar.tsx`
(search, filters, chips) and `CoffeeTableRow.tsx` (one coffee, its pack options and markers). The
rules without UI (filtering, sorting, one row per coffee, stale prices) are in `lib/coffeeTable.ts`,
tested by `pnpm test:unit`.

`TASTE_SEARCH_WORDS` and `isTasteSearch()` in `lib/i18n.ts` keep the taste-search hint in one list.
It appears beside the result summary for taste words in both languages, with or without diacritics;
it does not change the filter or guess a coffee's taste.

**Rows**
- The list opens with the cheapest coffee per 100 g of each roaster, after the filters and price limits, by the
  owner's decision (#609). A set (`isSet()`), several packs sold as one (`isMultipack()`) or an unclear price
  stands for its roaster only when nothing else of it matches. The line above the table (`#list-view`) switches to every coffee, `?show=all` in the address, and
  "Clear" leaves the view as it is. "+17" after a roaster's name filters by it, and says how many more match.
- Every coffee shows at once, without that line, when a roaster is chosen or a text is typed (`asksForAll()`), and
  on pages with 15 coffees or fewer. `#result-count` and the price ruler count every match in both views; the
  page range below the table counts the rows.
  The ruler stands for the coffees that match all but the price (`matchingPacks()`); its line says how many of
  them are within it, the same number as `#result-count` and the sheet's button. Its scale never changes.
- One row per coffee (product URL), shown at its cheapest pack per 100 g. Weight, price, sorting and
  the price limit all use that pack. "N packs" opens every pack that matches the filters. With a pack size
  chosen, the row, its options and the comparison use only packs of that size.
- `CoffeeTable.astro` still ships one entry per pack; `groupByCoffee()` groups them after filtering. Packs of a
  coffee with the same weight, roast type and shown option text are one entry at the lowest price
  (`mergeSamePacks()`). "This week" and the saved weeks count them as one pack too (`buildDigest()`).
- The table shows one page of 15 coffees, in the server HTML too. Below it, visitors choose 15, 30, 60,
  100 or all (`PAGE_SIZES`) and turn pages. A new search, filter or sort starts at the first page; they
  always cover every coffee of the view. Every coffee at once kept a slow phone busy for 4 seconds, so never by default.
- Keep the data small. `packRows()` sends one list per field and a value repeated from pack to pack only
  once, so keep a coffee's packs next to each other. `unpackRows()` adds what the browser can work out:
  labels and the price per 100 g. A list of numbers in the island's props goes as JSON text, because
  Astro wraps every item in a list of its own.
- The packaging variant shows only its value, without the grind (`variantLabel()`): "Option: value" loses
  the prefix, and a bare weight like "500g" is dropped. Price history keeps the shop's own text.
- The roast type sits under the name, except on the roast-type pages, so capsules and drip bags
  never pass for bags of beans. Without a stated roast type it says "Roast not stated": the data
  keeps `null`, the filter value is `not-stated`. Such coffees are on the pages that promise no roast
  (all, origins, blends, decaf), never on the roast-type pages, the price signs or in suggestions.
- Blends are on the roast-type pages too. The Blends and Decaf pages are another way to look at the same
  coffees, so a coffee can be on several pages.
- Coffees the shop marks as sold out are left out of the whole site (`isListed()` in
  `lib/coffees.ts`); a pre-order has a "Pre-order" badge under its name.
- "Decaf" shows whether or not the process is known.
- "Lowest price" marks the lowest €/100 g, sets included, only on pages with 3 or more coffees.
  It means the lowest of any pack size, also when a size is chosen.
- Prices go through `formatEur(amount, lang)`: "€3.00" in English, "3,00 €" in Slovak.

**Probable scrape errors** (one product with the same price for several weights, `priceSuspects()`)
stay visible with a "Price unclear" badge. They have an empty `data-per100g`, sort with the rows that
have no value, and never count as "Lowest price".

**Search, filters, sorting**
- Search ignores diacritics and matches every word in the name, the roaster, the country, the process,
  the roast or decaf. The words people type for a process or decaf, in both languages, are `SEARCH_WORDS` in
  `lib/i18n.ts`. `BREWING_WORDS` there are the ways to brew a stated roast, as in the guide on choosing a
  coffee. They match only whole, or "káva" would find "prekvapkávač". `unpackRows()` builds each pack's search text once. Each filter (pack, roaster, origin, process, roast) takes several choices.
- The Pack filter (`?size=250`, labels in `PACK_SIZE_LABELS`) offers only sizes the page has. None is chosen for
  the visitor: one coffee in five has no small pack and would silently disappear. With any filter or text,
  the price ruler is made in the browser (`rulerPrices()`), without the grey bars of the whole catalogue.
- The roast filter is hidden on the roast-type pages. The decaf page keeps it, since decafs come in
  every roast.
- **The address holds the filters** (`?roaster=Goriffee&origin=Kenya&q=…&min=3&max=6&show=all`), on every page with the
  table: `viewFromSearch()` and `searchFromView()`. Values are the filter keys, and one that no coffee
  has is ignored. A roaster's name links to its coffees this way (`roasterCoffeesHref()`).
- The default sort is price per 100 g, cheapest first. Rows with no value stay at the bottom in
  both directions.
- Applied filters and the searched text show as removable chips. On desktop only the price limit does, because
  the text field and the filter buttons show their own value; on phones a pack size marked above the table has none. The price ruler has two handles, the least and the most to pay. The empty state names its cause and offers Clear.
- On desktop "Columns" hides columns until the page is left, and each row's "…" menu copies its link,
  filters by its roaster or origin, and reports wrong data. The menu is a plain button until first pressed.
- Compare takes up to 3 coffees, each at the pack its row shows, with price history from
  `price_history.csv`.
- The header search (⌘K / Ctrl+K, every page) is separate: see "Header".

**UI change verification**

Before finishing any UI change, run `pnpm dev` and use the Playwright MCP browser to open
`/coffees/` at the address it prints. Don't assume port 4321: another checkout may hold it, and Astro
then takes the next one. Inspect and screenshot the coffee table at **375 px** and
**1440 px** wide, then verify that applying a filter changes the matching rows and that sorting
changes their order. Review the screenshots visually; passing automated tests alone is not enough.

Claude Code's Playwright MCP is configured per developer. If it is not available, configure it once
with `claude mcp add playwright -- npx @playwright/mcp@latest`.

Keep the browser regression coverage in `e2e/coffee-table-visual.spec.ts` current: it snapshots the
default desktop table, active filters, empty search results, and the mobile table, always with the
spec's own coffees (`PACKS`), so new data never changes them. Run
`pnpm test:e2e` after changing table behavior or presentation; update snapshots only
when the visual change is intentional.

**Layout**
- The full seven columns need about 1024px, so the switch to the compact layout is at `lg`, not `md`.
- Below `lg`: roaster, roast type and process fold into the line under the name, and one cell stacks
  €/100 g, price and weight. That cell's header sorts by €/100 g. Below 520px the Origin column is hidden and
  the line under the name has the country too. The row menu is hidden, and so is the breadcrumb on `/coffees/…`.
- Below `lg` the sticky bar has the usual pack sizes (`RadioGroup`, the same `size` filter) and the Filters
  button. Its bottom sheet holds everything: the text field first, the price ruler last, and "Show … coffees" always in view. Both have ids, so they
  are drawn once: in the sheet, or on desktop in their own place.
- The server draws the desktop version and `isDesktop` changes it after loading. Hide with CSS too whatever
  phones don't show, and draw what they do show in the server HTML, or the page jumps.
- The server draws the table without the filters in the address. On such an address an inline script in
  `CoffeeTable.astro` sets `data-filtering` on `<html>`, which shows "Loading coffees…" instead of
  everything below the toolbar until the island has applied them (10 seconds at most), so the rows don't jump. Hide there whatever you add below the table.
- Form controls use 16px text below `lg`, or iOS zooms in on focus.
- On short screens (the `short:` variant, up to 500px high, e.g. phones in landscape) nothing is
  sticky: the header, toolbar and column headers would cover half the screen.

**Freshness**
- Ages are counted from the visitor's clock, not the build's. A site whose scraper stops also stops
  rebuilding, so build-time ages would stay "fresh" forever. The island starts from the build time,
  so server and client HTML match, and switches to `Date.now()` once hydrated.
  `FreshnessBadge.astro` in the footer does the same with an inline script.
- Data older than 8 days: an alert above the toolbar replaces the "updated N days ago" note.
- A row not seen for over 21 days gets a clock icon with the date. While the whole table is overdue,
  only rows older than the last update get it, and a line below the table explains it.

**Accessibility**
- The table has a hidden caption that names the sort, and coffee links announce that they open in a
  new tab.

**Test hooks:** the e2e suite relies on `.ct-decaf-tag` and on `#result-count`, which must stay empty
in the server HTML: its text is the sign that the table has hydrated. It counts every match, on
this page or not.

## Statistics

GoatCounter counts events only in a build with `GOATCOUNTER_CODE`. Never send it test events: block `gc.zgo.at`
and set your own `window.goatcounter = { count: console.log }`.

- **`out:<host><path>`**: a click on a link to another site, from the script in `Layout.astro`. Keep these
  names, or the numbers can't be compared with older ones.
- Its referrer says where the click was: `scm <section> <place>`, such as `scm coffees table`. The section is
  the first part of the path without `/sk`, or `home`. The place is the nearest `data-place`: `header`, `menu`,
  `search` (a suggestion), `table`, `compare`, `ribbon`, `footer` or `corner` (the Ko-fi link on wide screens); elsewhere it is left out. A menu or sheet is
  drawn outside its parent, so it needs its own `data-place`.
- **`no-result: <text>`**: a table search that no coffee on the page matches, even without the filters. Sent two
  seconds after the last key press, once per text and page view. `noResultEvent()` in `lib/track.ts` skips texts
  that may be personal: with an `@`, or six digits with at most spaces or phone punctuation between them.
- **`list: …`**: what visitors do with the coffee list, each name once per page view. Only what they do
  themselves counts, never a choice from the address, nor one taken away. `list: seen` is the list opening, the
  number the others are a share of.
  - With a value, because it is from a short fixed list: `list: size 250` (`500`, `1000`, `over-1000`),
    `list: sort price` (any column, by its `SortKey`), `list: per page 30` (`15`, `60`, `100`, `all`).
  - Without one: `list: roaster`, `list: origin`, `list: process`, `list: roast`, `list: price`, `list: text`
    (typed into the list's own field), `list: columns` (one hidden), `list: compare` (the comparison opened),
    `list: show all` (the switch from one coffee per roaster).
    Never add which roaster, country, price or text it was.
- **No hit holds a typed text or a filter from the address:** `Layout.astro` passes everything GoatCounter's script
  sends through `cleanHit()` in `lib/track.ts`, which keeps only `utm_…` and `ref` of our own addresses' queries, and
  counts the page view itself only after that.
- Count a new event with `track()` from `lib/track.ts`. It waits for GoatCounter's script, which can load after the
  table; in the table use `count()`, which sends a name once.

## Languages

- No framework integration. `lib/lang.ts` reads the language from the `/sk` prefix and rewrites
  paths; components take an explicit `lang` prop.
- `lib/i18n.ts` holds the table's strings (`UI`) and the display labels for origin, process and roast
  type, keyed by the English value.
- An inline script in `Layout.astro` stores a language in `localStorage` (`scm-lang-choice`) only on a
  click on `.lang-switch`. Every page then redirects to that language's mirror, with the query string
  and anchor. With nothing chosen, a page opens in the language of its address; only `/` sends Slovak
  and Czech browsers to `/sk/`. Don't store a language on load: a visitor who chose nothing would get
  stuck in it.

## Theme

- The header's theme menu offers auto, light and dark and stores the choice in `localStorage` (`scm-theme`). An
  inline script in `<head>` applies it before the first paint, so nothing flashes.
- `data-theme` on `<html>` holds an explicit choice; no attribute means "auto" and follows the
  system. The token blocks and the `dark:` variant in `tailwind.css` honour both, so the dark values
  are written twice: change both.
- `.spruce-ground` makes a band dark in both themes (the footer).
- Preflight is on. `.prose-scm` styles long-form text and is opt-in by class, so it can't leak into
  components.
- `styles/custom.css` only loads the fonts, which are self-hosted for GDPR reasons, and their
  size-matched fallbacks, which stop the text from jumping. Don't preload the fonts: it delayed the
  first paint by about 0.4 s on a slow phone and gained nothing.
