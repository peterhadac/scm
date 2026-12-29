# Custom-domain migration plan

1. Set Astro's site to `https://slovakcoffeemap.info` and the base path to `/`;
   add the custom-domain `CNAME` to the public build artifact.
2. Update robots/sitemap guidance, the public catalogue skill, scraper
   identification, and repository/site documentation to the canonical host.
3. Migrate unit and browser-test routes from `/scm/...` to root paths, including
   the preview server readiness URL.
4. Run `pnpm check`, build and inspect the generated root paths/CNAME, then run
   the e2e suite on an isolated preview port.
