# Slovak Coffee Map

A daily catalogue of the coffees sold by Slovak roasters. A Python scraper reads their online shops
into YAML files, and an Astro site on GitHub Pages shows the result:
<https://slovakcoffeemap.info/>.

**Read first**, before you plan or change anything there. Claude Code loads the two `CLAUDE.md` files
by itself only when you open a file in their folder.

| For | Read |
|---|---|
| The scraper, the options in `roasters.yaml`, a flagged coffee, a roaster health issue | [`scraper/CLAUDE.md`](./scraper/CLAUDE.md) |
| Anything on the site | [`src/CLAUDE.md`](./src/CLAUDE.md) |
| How the scrape works, and why a coffee is or isn't published | [`Architecture.md`](./Architecture.md) |
| Logo, colours, typography, spacing and motion; binding for all UI code | [`Design.md`](./Design.md) |
| Who the site is for and what it promises | [`PRODUCT.md`](./PRODUCT.md) |
| Coffee and project terms, English and Slovak | [`GLOSSARY.md`](./GLOSSARY.md) |
| A past decision, before changing what it covers | [`docs/adr/`](./docs/adr/) |

## Files

```
roasters.yaml          ← the roasters we scrape and how to read their shops (checked by roasters.schema.yaml)
other-roasters.yaml    ← Slovak roasteries we don't scrape, only for the map page; the scraper never reads it
scraper/               ← the scraper (Python, uv), its tests and saved shop pages
data/
  products.yaml        ← the coffees; the site is built from this file and roasters.yaml
  price_history.csv, quality_history.csv, scrape_status.yaml   ← also written by the scrape
  products.schema.yaml, coffee_origins.yaml, checked_pages.yaml ← edited by hand
src/                   ← the site (Astro, pnpm)
unit/, e2e/            ← the site's unit and browser tests (Playwright)
astro.config.mjs       ← canonical site is `https://slovakcoffeemap.info`, hosted at `/`
skills/                ← the public skill people install to ask an agent about our data
.agents/skills/, .claude/skills/  ← skills for working on this repo
.github/workflows/     ← see "Workflows"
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
# Scrape one roaster into a copy of the data. Without --data-dir it changes the real data/.
uv run --directory scraper python scrape.py --only NAME --data-dir /tmp/trial --flagged-report /tmp/trial/flagged.md

# Site
pnpm install
pnpm dev                       # local server with live reload
pnpm test:unit                 # the logic in src/lib, in seconds
pnpm build && pnpm test:e2e    # the built site in a browser
pnpm drawings                  # pictures on the Drinks and Brew methods pages, from a running preview
pnpm carousel                  # pictures in the homepage carousel; needs no preview

# Instagram posts from today's data: pictures and captions in instagram/<date>/ (not committed)
pnpm instagram:weekly          # filter and espresso prices, with the change in a week
pnpm instagram:monthly         # origins and their prices, with the change in a month

# The scraper tests also run before each push, if `pnpm install` has set the hook and scraper/.venv exists.
# Before a PR: type check, unit tests, YAML lint, schema/scraper tests and build. Not e2e.
pnpm check
```

- **Tests come with the change:** a changed rule in `src/lib` gets a unit test on small inline data.
  After changing how the table filters, sorts or translates, also run `pnpm test:e2e`.
- **e2e in an agent session:** `astro preview` moves to the background there, so Playwright can't start
  it. Start it yourself on a free port and name it in `E2E_PORT`: Playwright then tests that server,
  so check that nothing else answers there first. For example `pnpm preview --port 4477`, then
  `E2E_PORT=4477 pnpm test:e2e`, then `pnpm preview stop`.
- **Lighthouse:** `pnpm build`, then `npx @lhci/cli@0.15.x collect` and `npx @lhci/cli@0.15.x assert`.
  `autorun`, which CI uses, also uploads the report to public storage for a few days. The minimum
  scores are in [`.lighthouserc.json`](./.lighthouserc.json): `error` fails the job, `warn` doesn't.

## Workflows

| File | Runs | Does |
|---|---|---|
| `scrape.yml` | Daily at 8:00 UTC, or by hand | Scrapes, commits `data/` to `main`, updates the health and flagged issues |
| `pages.yml` | Push to `main`, after a successful scrape, or by hand | Builds and deploys the site (Pages source in the repo settings: "GitHub Actions") |
| `ci.yml` | PR, push to `main` | The checks in `pnpm check` |
| `e2e.yml` | PR, push to `main`, after a successful scrape | Browser tests, and Lighthouse except after a scrape |
| `instagram.yml` | Mondays (prices) and the month's first Tuesday (origins), a PR that changes the posts, or by hand | Draws the Instagram posts, kept for 90 days as artifacts, and schedules the Slovak ones in BulkPublish for 17:00 UTC. A PR only draws; by hand you choose |
| `autorebase.yml` | Push to `main` | Rebases all open PRs targeting `main` |

- **`main` takes only PRs** whose `site-build`, `scraper-tests` and `e2e` pass and that are up to date
  with `main` (ruleset "Protect main" in the repo settings). `autorebase.yml` updates open PRs after
  a merge; if a rebase conflicts, resolve it and update the PR manually. Checks must pass again after
  a rebase. Lighthouse isn't required, so look at it yourself. Rename one of those jobs and the
  ruleset has to change too, or no PR can merge.
- **PR checks after an automated rebase:** `GITHUB_TOKEN` updates do not start PR checks automatically;
  GitHub may hold those runs for approval. Set the optional `AUTOREBASE_TOKEN` Actions secret to a
  token with contents and pull-request write permission if rebases should trigger checks without approval.
- **The daily scrape is the one exception.** It pushes with a deploy key (`SCRAPE_DEPLOY_KEY`) that the
  ruleset lets through. Never use that key for anything else.
- **The scrape's own push starts no workflow:** its commit says `[skip ci]`. So `pages.yml` and
  `e2e.yml` wait for the workflow named "Scrape coffee data" to finish. Rename it in all three files,
  or new data no longer reaches the site.
- **Alerts are issues:** "Daily scrape failing" (closed by the next good run; a run GitHub never
  started isn't reported), "Site deploy failing", "Instagram posts failing" and "E2E tests failing after scrape", next to the
  scraper's own ("Health and quality checks" in `scraper/CLAUDE.md`).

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
3. Scrape it into a copy of the data (see "Commands") and compare its entries in
   `/tmp/trial/products.yaml` with the shop. This also checks the new entry against the schema.
4. No coffees found? Add `scraper: playwright` and try again. Facts missing? Follow
   [`docs/improving-extraction-rules.md`](./docs/improving-extraction-rules.md).
5. Commit without the scraped data. The next daily run adds the coffees.

## Planning larger features

A change that touches several files or behaviours together (a schema migration, a new workflow, a new
section of the site) gets a design spec in `docs/superpowers/specs/` and a plan in
`docs/superpowers/plans/` before it is built. Delete both when it ships. A decision that outlasts the
feature becomes a short record in `docs/adr/`.

## Issues and PRs

- **Repeat the closing keyword for every issue:** `Fixes #10, Fixes #11`, not `Fixes #10, #11`. GitHub
  closes only the issue right after the keyword, and the others silently stay open.
- **Open every PR as a draft** (`gh pr create --draft`), and run `gh pr ready` only after a separate
  review found nothing left to fix. GitHub refuses to merge a draft, so nobody merges it by mistake.
- **One issue per PR** where practical. When fixing several in parallel worktrees, open one PR for each.

## Secrets and variables

- `SCRAPE_DEPLOY_KEY` (Actions secret): the private half of the deploy key "Daily scrape: push data to
  main". Without it the scrape can't check out the repo. To replace it, make a new key pair, add the
  public half as a deploy key with write access, and store the private half here.

- `BULKPUBLISH_API_KEY` (Actions secret): lets `scripts/publish-instagram.ts` schedule Instagram posts at
  <https://app.bulkpublish.com>. Our Instagram account is connected there.

These repository variables are optional: `pages.yml` passes them to the build, and without them (local
builds, forks) the feature is left out.

- `GOATCOUNTER_CODE`: visitor statistics, including clicks on links to roasters. They are what we show
  roasters about the traffic we send them.
- `GISCUS_REPO_ID`, `GISCUS_CATEGORY_ID`, `GISCUS_CATEGORY`: comments on the "This week" page.
