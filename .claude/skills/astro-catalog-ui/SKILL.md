---
name: astro-catalog-ui
description: Use when changing or reviewing the Slovak Coffee Map Astro coffee catalogue, CoffeeTable, filters, sorting, responsive table UI, or its performance.
---

# Slovak Coffee Map catalogue UI

Read the root `CLAUDE.md`, `src/CLAUDE.md`, `Design.md`, and `PRODUCT.md` before changing UI. They
are binding: shadcn/ui is the component set, `src/styles/tailwind.css` owns design tokens, and
transitions come from the recipes in `src/styles/transitions.css`.

## Data and rendering

- `src/lib/coffees.ts` selects and normalizes the build-time data from `data/products.yaml`.
- `src/components/CoffeeTable.astro` prepares rows and labels; `src/lib/coffeeTable.ts` owns pure
  table rules; `CoffeeTableIsland.tsx` and its toolbar/row components own hydrated interactions.
- Keep new pages and components static unless they require browser interaction. The table's existing
  island is the client boundary; don't add a new client bundle for presentational markup.
- Only `status: ok` products are published. Preserve missing values as missing, keep fixed English
  keys in `data-origin`, `data-process`, and `data-roast`, and do not translate coffee or roaster
  names.
- The table shows one row per product URL using its cheapest pack per 100 g. It starts with one page
  of 15 coffees; visitors can choose 15, 30, 60, 100, or all and navigate between pages. Search,
  filtering, and sorting cover all matches.

## Components and styling

- Use the installed shadcn primitives in `src/components/ui/`, following their project adaptations
  in `src/CLAUDE.md`. `components.json` maps `ui` to `@/components/ui` and tokens to
  `src/styles/tailwind.css`.
- Do not add bespoke UI primitives, default shadcn palette tokens, one-off motion, or bespoke
  component styling that conflicts with `Design.md`.
- Keep the full-width table at `lg` (1024 px); below it use the compact layout. Test narrow layouts
  at 375 px and guard against horizontal overflow, clipped names, and inaccessible actions.

## Filter state and links

- Filter and search state is shareable in the URL. Use `viewFromSearch()` and `searchFromView()`;
  preserve English canonical filter keys in both languages.
- Unknown filter values are ignored. Keep roaster links built through `roasterCoffeesHref()` and
  retain removable active-filter chips and the cause-specific empty state.
- Sort defaults to ascending €/100 g, with rows lacking a value at the bottom in either direction.

## Quality gates

- Lighthouse assertions are defined in `.lighthouserc.json`: accessibility is an error below 0.95;
  performance and SEO warn below 0.90. Do not claim a budget that is not configured there.
- After source edits, let the Claude hook run `pnpm typecheck`. For table presentation or behavior,
  run `pnpm build && pnpm test:e2e`.
- Before completing any UI change, run `pnpm dev` and use the Playwright MCP to open `/coffees/` at
  the address it prints. Don't assume port 4321: another checkout may hold it, and Astro then takes
  the next one. Visually inspect screenshots at 375 px and 1440 px and
  exercise filter and sort interactions.
- Keep `e2e/coffee-table-visual.spec.ts` snapshots for the desktop default, active filter, empty
  search, and mobile viewport states. Refresh baselines only for intentional visual changes.
