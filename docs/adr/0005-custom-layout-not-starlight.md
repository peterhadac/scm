# A custom layout instead of Starlight

The site was first built on Starlight, an Astro framework for documentation sites. We kept Astro and replaced Starlight with our own `src/layouts/Layout.astro` (#121, #123). Starlight's page frame showed through every design: its sidebar could be restyled, but the pages still looked like documentation, and this site is a coffee table with a few content pages. The data code, public data files and page addresses didn't depend on Starlight, so they stayed as they were.

## Considered options

The full comparison is in [#101](https://github.com/peterhadac/scm/pull/101), which was closed without merging.

- **Keep Starlight and override more of it**: rejected. It is the least work, but its design limit had already been reached.
- **Rewrite in SvelteKit, Next.js, Nuxt or Eleventy**: rejected. Each is a rewrite that adds nothing the site lacks.
- **Start from a bought Astro theme**: rejected. Themes get in the way of custom data views, so we would end up with our own design system anyway.

## Consequences

- The menu, language switch, theme switch and sitemap setup are ours to maintain; Starlight used to bring them.
- Starlight's built-in search went with it. The site's search (`SearchMenu.tsx`) is our own, added later in #324.
