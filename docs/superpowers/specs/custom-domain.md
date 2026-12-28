# Custom-domain migration

## Goal

Publish Slovak Coffee Map at `https://slovakcoffeemap.info/` as the canonical
site root instead of `https://peterhadac.github.io/scm/`.

## Requirements

- Astro-generated links, canonical URLs, and sitemap entries use
  `https://slovakcoffeemap.info` with a root base path.
- The deployed Pages artifact includes a `CNAME` file for
  `slovakcoffeemap.info`.
- The public robots file and installable coffee skill point to the canonical
  site's root endpoints.
- Site instructions, README, scraper user-agent, and tests stop assuming the
  `/scm` path prefix.
- Existing English and Slovak routes, data endpoints, and page behavior remain
  unchanged apart from their canonical host/path.

## Out of scope

- Registrar DNS changes and GitHub repository Pages settings; those require
  account/provider configuration and must be completed by the owner.
- Preserving the old `peterhadac.github.io/scm` deep links.
