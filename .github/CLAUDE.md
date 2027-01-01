# Workflows and secrets (`.github/`)

What each GitHub Actions workflow does, how `main` is protected, and the secrets and variables they use.
Paths are from the repo root.

## Workflows

| File | Runs | Does |
|---|---|---|
| `scrape.yml` | Daily at 0:17 UTC, in practice hours later, or by hand | Scrapes, commits `data/` to `main`, updates the health and flagged issues |
| `pages.yml` | Push to `main`, after a successful scrape, or by hand | Builds and deploys the site (Pages source in the repo settings: "GitHub Actions") |
| `ci.yml` | PR, push to `main` | The checks in `pnpm check` |
| `e2e.yml` | PR, push to `main`, after a successful scrape | Browser tests with the fixed coffees in `e2e/data`, and after a scrape with its data. Lighthouse except after a scrape |
| `instagram.yml` | Mondays (prices) and the month's first Tuesday (origins), a PR that changes the posts, or by hand | Draws the Instagram posts, kept for 90 days as artifacts, and schedules the Slovak ones in BulkPublish for 17:00 UTC. A PR only draws; by hand you choose |
| `links.yml` | Sundays, or by hand | Opens every roaster's website and keeps the "Roaster links to check" issue |
| `trial.yml` | By hand, on any branch | Scrapes the roasters named in `only` into a copy of the data and lists what it read in the run summary. Red when one isn't `ok`. It can't change `data/` |
| `autorebase.yml` | Push to `main`, after a successful scrape | Rebases the open PRs with auto-merge on |

- **`main` takes only PRs** whose `site-build`, `scraper-tests` and `e2e` pass and that are up to date
  with `main` (ruleset "Protect main" in the repo settings). `autorebase.yml` updates the PRs with
  auto-merge on after a merge or a scrape. All others, drafts and Dependabot's too, stay behind until
  `gh pr update-branch N --rebase`. Checks must pass again after a rebase. Lighthouse isn't required,
  so look at it yourself. Rename one of those jobs and the ruleset has to change too, or no PR can
  merge.
- **When a rebase conflicts,** the "Autorebase open PRs" run fails and names the PR; the other PRs are
  still rebased. That PR can't merge until someone checks out its branch, runs `git fetch origin` and
  `git rebase origin/main`, resolves the conflict and pushes with `git push --force-with-lease`.
  On a Dependabot PR, comment `@dependabot recreate` instead. For a PR without auto-merge, a conflict
  shows only when `gh pr update-branch N --rebase` runs.
- **PR checks after an automated rebase** start by themselves only because `autorebase.yml` uses
  `AUTOREBASE_TOKEN` (see "Secrets and variables"). After a rebase with `GITHUB_TOKEN` they wait for
  approval.
- **The daily scrape is the one exception.** It pushes with a deploy key (`SCRAPE_DEPLOY_KEY`) that the
  ruleset lets through. Only the job `save` in `scrape.yml` gets it: that job runs none of our code and
  no packages. Never use that key for anything else.
- **When the job `scrape` passed but `save` failed,** repeat only the save: "Re-run failed jobs" on the
  run's page, or `gh run rerun RUN_ID --failed`. It takes the scraped files from the run's artifact
  `scraped`, kept for 7 days. Do it before the next scrape has saved its data: after that the old data
  conflicts, and isn't needed.
- **The scrape's own push starts no workflow:** its commit says `[skip ci]`. So `pages.yml`,
  `e2e.yml` and `autorebase.yml` wait for the workflow named "Scrape coffee data" to finish. Rename it
  in all four files, or new data no longer reaches the site and open PRs stay behind `main`.
- **Alerts are issues:** "Daily scrape failing" (closed by the next good run; a run GitHub never
  started isn't reported), "Site deploy failing", "Instagram posts failing" and "E2E tests failing after scrape", next to the
  scraper's own ("Health and quality checks" in `scraper/CLAUDE.md`).
- **Pin every action to a commit,** with its exact version in a comment, and give every checkout
  `persist-credentials: false` unless the job pushes. `pnpm lint:workflows` checks both. In a workflow
  with several jobs, give permissions above `contents: read` only to the job that needs them.

## Secrets and variables

- `SCRAPE_DEPLOY_KEY` (Actions secret): the private half of the deploy key "Daily scrape: push data to
  main". Without it the job `save` can't push the data. To replace it, make a new key pair, add the
  public half as a deploy key with write access, and store the private half here.

- `AUTOREBASE_TOKEN` (Actions secret): the owner's fine-grained token that `autorebase.yml` rebases PRs
  with, so that their checks start and auto-merge can finish. **It expires about 31 March 2027.** After
  that the workflow fails and PRs stay behind `main`. To replace it, the owner creates a new
  fine-grained token for this repo only, with an expiry date and read and write access to Contents,
  Pull requests and Workflows (for PRs that change a workflow), stores it with
  `gh secret set AUTOREBASE_TOKEN`, and updates the date here.

- `BULKPUBLISH_API_KEY` (Actions secret): lets `scripts/publish-instagram.ts` schedule Instagram posts at
  <https://app.bulkpublish.com>. Our Instagram account is connected there.

These repository variables are optional: `pages.yml` passes them to the build, and without them (local
builds, forks) the feature is left out.

- `GOATCOUNTER_CODE`: visitor statistics, including clicks on links to roasters. They are what we show
  roasters about the traffic we send them.
- `GISCUS_REPO_ID`, `GISCUS_CATEGORY_ID`, `GISCUS_CATEGORY`: comments on the "This week" page.
