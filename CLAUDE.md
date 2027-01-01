# Slovak Coffee Map

A daily catalogue of the coffees sold by Slovak roasters. A Python scraper reads their online shops
into YAML files, and an Astro site on GitHub Pages shows the result:
<https://slovakcoffeemap.info/>.

**Read first**, before you plan or change anything there. Claude Code loads the three `CLAUDE.md`
files by itself only when you open a file in their folder.

| For | Read |
|---|---|
| The scraper, the options in `roasters.yaml`, a flagged coffee, a roaster health issue | [`scraper/CLAUDE.md`](./scraper/CLAUDE.md) |
| Anything on the site | [`src/CLAUDE.md`](./src/CLAUDE.md) |
| Anything in `.github/`, a failed workflow or deploy, a secret, a rebase | [`.github/CLAUDE.md`](./.github/CLAUDE.md) |
| How the scrape works, and why a coffee is or isn't published | [`Architecture.md`](./Architecture.md) |
| Logo, colours, typography, spacing and motion; binding for all UI code | [`Design.md`](./Design.md) |
| Who the site is for and what it promises | [`PRODUCT.md`](./PRODUCT.md) |
| Coffee and project terms, English and Slovak | [`GLOSSARY.md`](./GLOSSARY.md) |
| A past decision, before changing what it covers | [`docs/adr/`](./docs/adr/) |

## Files

```
roasters.yaml          ← the roasters we scrape and how to read their shops (checked by roasters.schema.yaml)
other-roasters.yaml    ← Slovak roasteries we don't scrape, only for the map page; the scrape never reads it
scraper/               ← the scraper (Python, uv), its tests and saved shop pages
data/
  products.yaml        ← the coffees; the site is built from this file and roasters.yaml
  price_history.csv, quality_history.csv, scrape_status.yaml   ← also written by the scrape
  weeks/               ← immutable saved digests for finished ISO weeks, from 2026-53
  products.schema.yaml, coffee_origins.yaml, checked_pages.yaml ← edited by hand
src/                   ← the site (Astro, pnpm)
unit/, e2e/            ← the site's unit and browser tests (Playwright)
astro.config.mjs       ← canonical site is `https://slovakcoffeemap.info`, hosted at `/`
skills/                ← the public skill people install to ask an agent about our data
.agents/skills/, .claude/skills/  ← skills for working on this repo
.github/workflows/     ← see `.github/CLAUDE.md`
```

## Data

Both halves rely on this about `data/products.yaml`. The rest is in
[`Architecture.md`](./Architecture.md#what-is-stored).

- It maps a roaster's `slug` to a list of entries. Only entries with `status: ok` are on the site.
- **`origin`, `process` and `roast_type` hold fixed English values**, whatever language the shop uses.
  The site filters by them in both languages. A new value needs an English and a Slovak label in
  `src/lib/i18n.ts`, or the site shows the raw key.
- **`roast_type` is `null` when the shop doesn't state it.** The coffee is still on the site, as "Roast
  not stated", but never on a page or in a suggestion that promises a roast.
- **Count coffees by URL, not by entry.** A coffee sold in both roasts has two entries, and a blend
  has the origin `Blend` ([ADR 0004](./docs/adr/0004-blends-and-both-roasts.md)).
- `price` is in euros, for the whole pack.
- `git diff` and `git show` only name `data/products.yaml` and the lock files (`.gitattributes`). Add
  `--text` to see their lines.

## Site rules that matter outside `src/`

- **UI is built only from shadcn/ui, and motion only from transitions.dev.**
- **Design tokens live only in `src/styles/tailwind.css`.** Undo shadcn CLI edits that add its default
  palette there.
- **Every page exists in English and, at the same path, under `/sk/`.** Change both.

## Commands

```bash
# Scraper
uv sync --directory scraper
uv run --directory scraper crawl4ai-setup   # installs browsers, for roasters with `scraper: playwright`
uv run --directory scraper pytest           # no network needed
pnpm lint:yaml                # YAML syntax and style checks
pnpm lint:py                  # mistakes in the scraper's code
pnpm lint:workflows           # mistakes and security problems in .github/
# Scrape one roaster into a copy of the data. Without --data-dir it stops; --write is for the daily workflow.
uv run --directory scraper python scrape.py --only NAME --data-dir /tmp/trial --flagged-report /tmp/trial/flagged.md

# Site
pnpm install
pnpm dev                       # local server with live reload
pnpm test:unit                 # the logic in src/lib, in seconds
pnpm test:e2e                  # the site in a browser, built from the fixed coffees in e2e/data
pnpm drawings                  # pictures on the Drinks and Brew methods pages, from a running preview
pnpm carousel                  # pictures in the homepage carousel; needs no preview

# Instagram posts from today's data: pictures and captions in instagram/<date>/ (not committed)
pnpm instagram:weekly          # filter and espresso prices, with the change in a week
pnpm instagram:monthly         # origins and their prices, with the change in a month

# The scraper tests also run before each push, if `pnpm install` has set the hook and uv is installed.
# Before a PR: type check, unit tests, YAML and workflow lint, Ruff, schema/scraper tests and build,
# all in parallel. Not e2e.
pnpm check
```

- **`pnpm test:e2e` leaves the site with the fixed coffees in `dist/`.** To test the last scrape, run
  `pnpm build && pnpm exec playwright test`. When the tests need a case the fixed coffees lack, add it
  to `e2e/data/products.yaml` by hand.
- **Tests come with the change:** a changed rule in `src/lib` gets a unit test on small inline data.
  After changing how the table filters, sorts or translates, also run `pnpm test:e2e`.
- **Lighthouse:** `pnpm build`, then `npx @lhci/cli@0.15.x collect` and `npx @lhci/cli@0.15.x assert`.
  `autorun`, which CI uses, also uploads the report to public storage for a few days. The minimum
  scores and the largest sizes, in bytes, are in [`.lighthouserc.json`](./.lighthouserc.json): `error`
  fails the job, `warn` doesn't. A PR that makes the page heavier on purpose raises the limit and says
  why. Locally, Lighthouse measures whatever answers on port 4321, so no other dev server may run there.

## Which roasters belong on the site

Coffee roasted in Slovakia belongs on the site, whoever roasts it. A Slovak brand whose coffee is
roasted by another company stays in (e.g. Habesh Coffee, roasted at Be:Café), placed in the brand's
own town. Leave a brand out only when its coffee is roasted abroad, or it has closed. This holds for
both `roasters.yaml` and `other-roasters.yaml`.

## Adding a New Roaster

1. Add it to `roasters.yaml` with `name`, `slug`, `url`, `scrape_url` (the page that lists its coffees)
   and `metadata.city` (its Slovak town). Delete it from `other-roasters.yaml` if it is there. All
   options are explained in [`scraper/CLAUDE.md`](./scraper/CLAUDE.md#roaster-options-roastersyaml).
2. If the town isn't in `CITY_COORDS` (`src/lib/mapData.ts`), add its coordinates there, or the
   roaster gets no dot on the map.
3. Scrape it into a copy of the data (see "Commands") and compare the list it prints with the shop:
   `ok` only says that the shop could be read, not that the facts are right. This also checks the new
   entry against the schema.
4. No coffees found? Add `scraper: playwright` and try again. Facts missing? Follow
   [`docs/improving-extraction-rules.md`](./docs/improving-extraction-rules.md).
5. Commit without the scraped data. The next daily run adds the coffees.
6. Push, then try the branch on GitHub, whose servers some shops refuse:
   `gh workflow run trial.yml --ref BRANCH -f only=NAME`. The run summary lists what it read. A shop
   refused there (`failed`) stays in `other-roasters.yaml`, or it would be on the map with no coffees.
   Refusals come and go, so try again on another day before giving up.

## Data-driven decisions

The owner decides from numbers. What you propose to build, change or drop comes with them. A direct request
from the owner is already decided. A bug, a wrong fact or a failed check needs no numbers: fix it.

1. **Measure the problem first:** how many coffees, roasters, pages or visits it touches, on which day, and
   how you counted. Call a guess a guess.
2. **No number about visitors yet? Count first.** Add an event ([`src/CLAUDE.md`](./src/CLAUDE.md) says how),
   wait about a month, then decide.
3. **Write the rule into the issue before you see the result,** such as "if more than 1 in 4 visits press
   Show all, the default is wrong".
4. **After it ships, measure the same way again** and write the result into the issue.

| Question | Numbers |
|---|---|
| What do we list, and what is missing? | `data/products.yaml`, totals in `/api/stats.json` |
| How did prices and the quality of our data change? | `data/price_history.csv`, `data/quality_history.csv` |
| What do visitors do? | GoatCounter. It is private: ask the owner for the numbers, and again before you write them into an issue, PR, commit or file, because this repo is public |

Numbers choose between options that keep the promises in [`PRODUCT.md`](./PRODUCT.md), such as the same rules
for every roaster. They never excuse breaking one.

## Planning larger features

A change that touches several files or behaviours together (a schema migration, a new workflow, a new
section of the site) gets a design spec in `docs/superpowers/specs/` and a plan in
`docs/superpowers/plans/` before it is built. Delete both when it ships. A decision that outlasts the
feature becomes a short record in `docs/adr/`.

## Issues and PRs

- **Repeat the closing keyword for every issue:** `Fixes #10, Fixes #11`, not `Fixes #10, #11`. GitHub
  closes only the issue right after the keyword, and the others silently stay open.
- **Open every PR as a draft** (`gh pr create --draft`). GitHub refuses to merge a draft, so nobody
  merges it by mistake. Only after a separate review found nothing left to fix, run `gh pr ready N`,
  `gh pr merge N --auto --squash` and `gh pr update-branch N --rebase`, in this order. From then on
  `autorebase.yml` keeps the PR up to date, and GitHub merges it once the checks pass, so don't wait
  for them. If the second command merges it at once, the third one fails, which is fine.
- **`main` takes only PRs** that are up to date with it and pass `site-build`, `scraper-tests` and
  `e2e`. Lighthouse isn't required, so look at it yourself.
- **One issue per PR** where practical. When fixing several in parallel worktrees, open one PR for each.
