# shadcn/ui migration: implementation plan

Spec: [`../specs/2026-12-24-shadcn-migration-design.md`](../specs/2026-12-24-shadcn-migration-design.md)

1. **Foundation**: add `@astrojs/react`, `components.json`, `@/` path alias; install
   button, badge, card, input, label, native-select, popover, separator, sheet,
   navigation-menu, empty, spinner, table (+ `lucide-react`, `tw-animate-css`).
2. **Tokens**: rewrite `src/styles/tailwind.css` (Preflight on, shadcn roles in light
   and dark from the `Design.md` palette, `data-theme`-aware `dark` variant, radius
   scale, base typography, opt-in `.prose-scm`). Reduce `custom.css` to the two font
   families; drop the MD3 snapshot, the dead animation/gauge/stock CSS and Playfair.
3. **Shell**: `SiteHeader.tsx` island (NavigationMenu, Sheet, theme toggle, language
   switch), `Wordmark.tsx`/`LogoIcon.tsx`; `Layout.astro` keeps only non-UI inline
   scripts; footer with Separator.
4. **Table**: split into `CoffeeTable.astro` (build-time data) and
   `CoffeeTableIsland.tsx` (Input, Popover + NativeSelect, sortable Table, Empty).
   Mobile shows the roaster under the coffee name instead of a column.
5. **Other surfaces**: hero (buttonVariants links), roaster strip (Card), landing
   cards, MemeCard, RecipeCard, WeeklyDigest (`DigestTable.tsx`), Comments, 404
   (Empty), stats (build-time `lib/stats.ts` + Tables; fixes the broken client
   script), origins index (Table), choropleth (Card + Badge legend), roaster map
   (Spinner, themed Leaflet popups), MDX tables via `mdxComponents.tsx`.
6. **Cleanup**: delete `ui/Button.astro`, `ui/Badge.astro`, `Card.astro`,
   `CardGrid.astro`, `Wordmark.astro`, `LogoIcon.astro`.
7. **Verify**: build, `pnpm test:e2e` (filters helper now clicks the Popover
   trigger), screenshots desktop/mobile/dark plus open states, design detector.
8. **Docs**: CLAUDE.md, Design.md, PRODUCT.md.
