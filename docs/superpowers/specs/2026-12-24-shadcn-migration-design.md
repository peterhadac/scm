# shadcn/ui migration: design

Date: 2026-12-24. Requested by the owner: "rework everything to be in shadcn".
Binding rule recorded in `PRODUCT.md` (Capabilities and Constraints).

## Goal

Every UI element on the site is a shadcn/ui component (upstream, installed with the
shadcn CLI into `src/components/ui/*.tsx`). Brand values still come from `Design.md`:
shadcn decides components and structure; the six-colour palette, two type families and
8px grid decide how they look. Behaviour, copy, data, URLs and the EN/SK mirrors stay
unchanged.

## Rendering model

- Astro pages stay static. A shadcn component used without a `client:*` directive is
  rendered to plain HTML at build time and ships no JavaScript.
- Hydrated React islands are used only where a shadcn component needs client-side
  state:
  - `SiteHeader` (`client:load`): NavigationMenu dropdowns on desktop, Sheet for the
    mobile menu, theme toggle Button.
  - `CoffeeTableIsland` (`client:load`): search Input, filter Popover with
    NativeSelects, sortable Table headers, clear Button.
- Theme pre-paint, language persistence, GoatCounter, Ko-fi and header-height scripts
  stay as small inline scripts: they are not UI.

## Tokens

- `src/styles/tailwind.css` is the single source for shadcn's semantic roles. Preflight
  is now enabled (the Starlight pages it was guarding against are gone), plus shadcn's
  base layer (`border-border`, `bg-background text-foreground`).
- Dark mode keeps the site's `data-theme` attribute contract (`auto` = no attribute,
  follows `prefers-color-scheme`). A custom `dark` variant reproduces that contract for
  the `dark:` classes inside shadcn components.
- `primary` stays Toxic Orange, but `primary-foreground` becomes Black Kite: white on
  `#FF6037` is about 3.0:1 and fails AA, while Black Kite on it is about 5.2:1.
- Radius scale on the 8px grid: `sm` 4px, `md` 8px, `lg` 16px, `xl` 24px.
- Process colours (washed/honey/natural) become extra variants on the shadcn Badge.

## Component mapping

| Before | After |
|---|---|
| `ui/Button.astro`, hero outline link | shadcn `Button` (`asChild` for links) |
| `ui/Badge.astro`, decaf tag, filter count | shadcn `Badge` (+ process variants) |
| `Card.astro`, `CardGrid.astro`, MemeCard frame, RecipeCard, digest sections | shadcn `Card` |
| CoffeeTable search / filters / table | `Input`, `Label`, `NativeSelect`, `Popover`, `Table`, `Button`, `Badge` |
| Header nav dropdowns, mobile menu, toggles | `NavigationMenu`, `Sheet`, `Button` |
| 404 page | `Empty` + `Button` |
| Map loading text | `Spinner` |
| Section rules, footer divider | `Separator` |
| MDX tables in prose pages | `Table` via MDX `components` mapping |
| Inline SVG UI icons, unicode sort arrows | `lucide-react` icons |

Stays custom (no shadcn equivalent; wrapped in shadcn containers where it helps): the
Leaflet roaster map, the origins choropleth SVG, the recipe grind-scale SVG, the
roaster marquee track, the logo and wordmark (brand assets governed by `Design.md`).

## Test contract

The Playwright suite keeps its invariants: `#coffee-table`, `tbody tr:not([hidden])`,
`data-origin` / `data-price`, `#filter-origin` as a real `<select>` (NativeSelect),
`button[data-sort="price"]`, `#result-count` filled once interactive. Only the filters
trigger changes from `<details>/<summary>` to a Popover button, so the helper that opens
it is updated. `#result-count` is filled after hydration, which keeps it a valid
"ready" signal.

## Out of scope

New features, copy rewrites, and resurrecting removed table features (sparklines,
stale icon, best-value pill).
