# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Home brewers buying beans (primary).** Slovak coffee drinkers deciding where to buy
  right now: comparing price-per-100g across roasters, or checking a known roaster's
  current stock, origin, or process before ordering. They arrive with a specific
  in-progress question ("what's in stock, and is it worth it"). Sessions are short:
  filter or sort, then click through to the roaster's own shop to buy.
- **Coffee newcomers.** People learning what to buy and how to brew it, served by the
  drinks and brew-method guides, the origin pages, and the weekly digest. They need
  orientation before they can use the table.
- **Roasters.** Tracked roasters see how their catalogue is represented and the referral
  traffic the site sends them (GoatCounter outbound-click events). They see that traffic
  in their own shop statistics too. Accurate, fair representation of their products is
  what earns their cooperation.
- **AI agents and developers.** Consumers of the public data: `coffees.json`,
  `digest.xml`, `api/stats.json`, and the installable agent skill
  (`npx skills add peterhadac/scm`) that recommends in-stock coffees from live data.

## Product Purpose

An automatically scraped (daily), normalized record of every coffee currently
sold by tracked Slovak roasters, growing from a lookup table into the go-to Slovak
specialty-coffee reference: the live data plus editorial guides and discovery surfaces
(map, origins, digest). The site is never a retailer. It never sells directly; every
product links out to the roaster's own page.

Success: the data is accurate and current enough that the "data updated" timestamp is
trustworthy; a buyer gets from question to the right roaster product page in a few
clicks; a newcomer leaves knowing what to buy; agents can rely on the public dataset.

## Positioning

- **Complete and neutral.** Every tracked Slovak roaster in one place, with no paid
  placement and no direct sales.
- **Fresh, honest data.** An automated daily scrape with visible staleness and gaps, plus
  an append-only price history over time.
- **Price-per-100g comparison.** Value normalized across roasters and bag sizes.
- **Bilingual.** Full English and Slovak mirrors of every page, serving locals as well as
  expats and visitors.

## Operating Context

- Data is scraped daily (GitHub Actions scrape, then a rebuild to GitHub Pages).
  Every surface is static and rebuilt from `data/products.yaml` and `roasters.yaml`.
- Surfaces: the coffee table and its roast-type variants (filter, espresso, Nespresso
  capsules, drip bags, blends, decaf), the roaster map, origin pages, "this week" digest
  plus finished-week pages and one-item-per-week RSS feeds, drinks and brew-method
  guides, the knowledge base, the AI Coffee Picker page, about-data, and stats.
- Every page exists in EN at `/` and SK at `/sk/` as a 1:1 mirror; the chosen language
  persists across visits.

## Capabilities and Constraints

- Controlled vocabularies (process, roast type, English origin names, the `Blend`
  sentinel) are the stable keys. Display labels are translated; filter values never are.
- Coffee names and roaster names are scraped proper nouns and are never translated.
  Only shouted capitals are calmed ("Káva KOLUMBIA" shows as "Káva Kolumbia", `lib/tidyName.ts`).
- Only `status: ok` products appear on the site. `incomplete` and `not_a_product` entries
  stay in the data but are excluded from display.
- A product's `last_seen` stops advancing when its roaster's scrape fails; rows older
  than 21 days are flagged as possibly stale.
- **UI is built only from shadcn/ui components** (binding, set by the owner
  2026-12-24). Every UI element uses a shadcn component (upstream, installed with the
  shadcn CLI into `src/components/ui/`), and no bespoke one-off widgets are added
  alongside them. Components from 21st.dev may be added the same way when they are built on shadcn, adapted to this
  project's tokens, motion and strings. shadcn sets the component set and structure; `Design.md` still sets
  every visual value. React (`@astrojs/react`) is the runtime for those components;
  pages stay static, and only the parts listed in `src/CLAUDE.md` ("Static by default") hydrate in the
  browser. Custom-drawn exceptions, which have no shadcn equivalent: the MapLibre roaster
  map, the origins choropleth, the homepage carousel, its map of
  Slovakia with the radar behind it, the moving backgrounds of its other slides, and the drifting row of roasters, the signpost plates, the tip ribbon, the recipe grind scale, the recipe finder's trail, and the logo and wordmark.

## Brand Commitments

- Name: Slovak Coffee Map. The logo, palette, type families, and spacing grid in
  `Design.md` are binding.
- Personality: precise, editorial, quietly confident. It reads like a well-made reference
  tool or specialist publication, not a storefront. Confidence comes from accurate data
  and restrained typography, not persuasive copy or promotional styling.
- Anti-references: generic e-commerce and SaaS. No Shopify-storefront product cards, no
  SaaS-dashboard stock icons or hero-metric templates, no promotional badges or urgency
  framing ("only 2 left!").

## Evidence on Hand

- Live dataset: the coffees in `data/products.yaml` and the roasters in `roasters.yaml`. Today's
  numbers are in `/api/stats.json`.
- Price time series: `data/price_history.csv`.
- Per-roaster scrape health: `data/scrape_status.yaml`.
- Public outputs: `coffees.json`, `digest.xml`, `api/stats.json`, and the agent skill.
- Brand assets: `public/logo-mark.svg`, `public/favicon.svg`, `logo-mark-512/1024.png`,
  `src/components/LogoIcon.tsx`.
- Absent; do not fabricate: user testimonials, roaster endorsements or partnerships,
  press coverage, traffic figures, and tasting notes or reviews written by the site.

## Product Principles

- **The data is the foundation of the hub.** Guides, map, origins, and digest earn their
  place by leading people to real, current coffees. Editorial content never drifts from
  the live data, and it never buries the table for someone who came to buy.
- **Data honesty over polish.** Missing fields (`—`), stale timestamps, and excluded
  states read as trustworthy gaps. They are never hidden or smoothed over.
- **Neutral by construction.** Every roaster is represented by the same rules. Ordering,
  emphasis, and copy never imply paid placement or editorial favoritism.
- **Task-first for buyers, guiding for newcomers.** Filtering, sorting, and price-per-100g
  scanning stay fast. Guidance lives on the surfaces newcomers use and doesn't slow
  comparison.
- **Link out, don't lock in.** The job ends at "here's the coffee and where to buy it."
  Nothing obscures or competes with the outbound link to the roaster's product page.

## Accessibility & Inclusion

WCAG AA baseline: ≥4.5:1 body-text contrast, ≥3:1 for large text and UI components, full
keyboard operability for the filter and sort controls, and a `prefers-reduced-motion`
alternative for every animation. Full parity between the EN and SK experiences. No unusual user-population
constraints beyond standard AA.
