# Slovak Coffee Map — Brand & Design System

> These rules are binding. When writing or editing any UI code for this project, follow them exactly.

## Idea

The site borrows Slovakia's own map language: hiking signposts and trail marks. A signpost pairs a destination with a number; this site pairs a coffee with a price per 100 g. Yellow plates point somewhere (they are always links), trail marks encode data, and everything around them stays quiet.

## Logo

The coffee-cherry map pin on a square chip, followed by "Slovak Coffee Map" on one line in the display face (weight 800).

- Chip `#10291F`, pin `#FFCD1C`, bean cutout `#10291F`, chip corner radius about 9% of its side. These never change with the theme.
- The wordmark uses the current foreground colour.
- Source: `src/components/LogoIcon.tsx`, `src/components/Wordmark.tsx`, `public/favicon.svg`, `public/logo-mark.svg` and the PNG exports.
- Ko-fi page (<https://ko-fi.com/slovakcoffeemap>), set by hand in its settings: `public/logo-mark-1024.png` as the picture, `docs/ko-fi-cover.png` as the cover, trail green `#1D8348` as the button colour (Ko-fi writes on it in white in light mode and near-black in dark mode, and no other brand colour is readable with both).
- Icon never below 16 px. No shadows, outlines or distortion, and no second symbol mark.

## Colour

| Name | Hex | Use |
|---|---|---|
| Signpost Yellow | `#FFCD1C` | Anything you can press or drag (see below) |
| Spruce | `#10291F` | Text, the drawn map of Slovakia, text on yellow |
| Map Paper | `#F4F7F2` | Page background |
| Clearing | `#E4ECE1` | Table headers, secondary surfaces |

**Yellow means "press or drag me".** Signpost plates, primary buttons, town dots, countries on the origins map, and the handles of the ridge and the price ruler. On the roaster map a town with a roaster we track is yellow and any other is white; both open the same way. Never use yellow to mark data (best value, a middle price, a share of a chart): use Spruce or a muted tint. Ribbons asking for a tip are yellow because the whole ribbon is a link. Three exceptions carry the brand, not an action: the logo, the homepage hero's ground and the site's name in the footer, where the cursor lights it. The honey trail mark is its own, darker yellow.

Never set yellow text on a light background: it is unreadable. Text links and focus rings are trail blue (`--link`, `--ring`).

**Trail marks** (white, colour, white) encode a coffee's process and nothing else, always beside its label:

| Colour | Hex | Process |
|---|---|---|
| Blue | `#1F5FAE` | Washed |
| Red | `#CE1F26` | Natural |
| Yellow | `#F5C400` | Honey |
| Green | `#1D8348` | Any other |

All values, including the dark theme, live in `src/styles/tailwind.css` as shadcn/ui's semantic roles.

**Drinks** (the liquids' own colours, only on drink and brew pages): coffee `#2A1710`, milk `#FFFDF8`, tonic `#CFE3F1`. Water on brew pages is Lake `#2F6668` (`--color-water`), a dark teal near Spruce: trail blue there clashed with the rest of the site and looked like the washed mark.

## Page shapes

Every page takes its shape from the question it answers. Don't fall back to a title, a paragraph and a boxed table.

| Page | Shape |
|---|---|
| Coffee tables, single origins | One short band with a price ruler from €0, drawn as a histogram (this page's coffees in Spruce, the rest of the catalogue behind them), whose handle filters the table by the most you'd pay per 100 g. The first coffee stays on the first screen (tested) |
| One coffee | A signpost to the roaster's shop with the price per 100 g as its number; below it the packs beside their price history, and a second post with comparable coffees, cheaper to the right and dearer to the left, all in Clearing so that the shop stays the one yellow way |
| One roaster | The same signpost to its shop, a plain note when we couldn't read it, its coffees from the cheapest per 100 g, and bars for its roasts and origins |
| Origins | The coffee belt, cropped just past the tropics; on phones it folds into three strips |
| Drinks | One glass stays in view and fills as you scroll: each step pours its ingredient, and the finished drink points to the beans |
| Brew methods | Coffee and water drawn to true scale; the method as a brewer that works through its steps as you scroll; a timer that counts up along the recipe's own steps while the poured water rises through it |
| Filter recipe finder | A trail of three forks (taste, roast, process); the way taken is thick, the ways still open are thin, and each number in the recipe names the choices that moved it |
| This week | The answer as one sentence, then a signpost: cheaper coffees point right, dearer ones left, the biggest move on top; never claim "nothing changed" when no shop was read |
| Catalogue stats | Full-width bands cut in proportion |
| AI picker | The command is the headline |
| Roaster map | The whole country with one dot per town, its number of roasters inside. Dots never cover each other: from afar they are nudged apart. On phones, where they don't all fit, near towns share a double-ringed dot until you tap it or zoom in |
| Knowledge base | A list in the order coffee travels, from the plant to the cup; each guide has its headings on the left and ends in a signpost to the next |
| About the data | One real record, field by field |

## Typography

One superfamily, self-hosted: Sofia Sans.

| Role | Face | Weight |
|---|---|---|
| Headings, wordmark, large numbers | Sofia Sans Extra Condensed (`font-display`) | 700-800 |
| Everything else | Sofia Sans (`font-sans`) | 400-700 |

Sentence case everywhere; no letter-spaced capitals. Numbers in columns use `tabular-nums`.

## Shape

- Corners are nearly square (2-12 px). No pills.
- The signpost plate (`.signpost`) is straight at the pole and pointed at the other end (`.signpost` points right, `.signpost-left` left). Use it only for links that lead somewhere, through `Signpost.astro`. Plates are yellow; where one post points two ways, the lesser way is Clearing (`tone="muted"`), as for dearer coffees on This week.
- The ridge (`RidgeWalk.tsx`) is the catalogue's own height profile: one step per coffee, sorted by price per 100 g. Never smooth it or draw a decorative one.
- On wide screens the homepage hero is laid out on the map: the headline sits in central Slovakia, over the few town dots there. A Spruce edge keeps it and the town names readable on yellow.
- Price history is drawn only where coffees are compared (`Sparkline`) and on a coffee's own page (`PriceHistory.astro`, in steps, because a price holds until it changes), never in the main table: it was removed there as noise.
- Prefer rules between rows to boxes around them. The coffee table is the exception.

## Motion

All motion comes from the [transitions.dev library](https://transitions.dev/library.html). Any new or changed UI uses the matching recipe from it; never invent a one-off animation or keep shadcn's stock `animate-in` / `transition-all` classes. The adapted recipes live in `src/styles/transitions.css`:

| Part | Recipe | How |
|---|---|---|
| Moving between pages | Page side-by-side | automatic (cross-document view transition) |
| Buttons | Button press and hover | automatic (`buttonVariants`) |
| Popover (map towns too), search dialog | Menu dropdown | automatic (`data-slot`) |
| Main menu, mobile filters | Drawer / sheet | automatic (`data-slot`) |
| Main menu's leading bands and links | Drawer / sheet, Texts reveal | `menu-gate`, `t-reveal` |
| Rows, badges, menu links, other hover colour | Hover: 120 ms in, 200 ms out | `t-hover` |
| Theme toggle, sort arrow | Icon swap, Text states swap | `t-swap` + `data-active` |
| Hero, empty state | Texts reveal | `t-reveal`, `--i` for the stagger |
| Result count, Clear button | Text swap soft | `t-soft`, re-key to replay |
| Filter count | Notification badge | `t-pop` |
| Filter chips | Chip add and remove | `t-chip-wrap` + `t-chip` |
| Sorting | Table sort reorder | `CoffeeTableIsland.tsx`; a cross-fade above 50 rows |
| Outbound arrow | Learn more hover | `t-learn-arrow` |
| Signpost plates, origin countries, town dots | Hover: 120 ms in, 200 ms out | `t-hover` |
| Homepage call to action | Button press and hover | `t-press` |
| Footer name lit around the cursor | Hover: 120 ms in, 200 ms out | `t-spotlight` |
| Recipe finder: numbers | Number pop-in | `t-digit`, digits keyed by value |
| Recipe finder: the way taken | Checkbox check (drawn stroke) | `t-route`, re-key to replay |
| Recipe finder: water down the trail | Animated beam (21st.dev, chosen by the owner) | `t-beam`, `t-beam-stop`; one pass per choice, never looping |
| Recipe finder: pours | Card resize | `t-resize` |

Three exceptions, chosen by the owner. The first, from 21st.dev, is the brew timer's water (`t-pour`). It rises with the recipe's pours and cuts the clock and the instruction in two, solid above the surface and outlined below. It moves only with the clock, never for show.

The second, after [motionsites.ai's Cherry Float](https://motionsites.ai/design/cherry-float-build), is the recipe that makes itself (`RecipeBuild.astro`, three.js drawings in `src/lib/recipeScene.ts`) on drink and brew pages. Glass is drawn as its edges in the text colour, so it shows on both themes. Every brew method stands on a barista's scale that shows the brew time and the recipe's own grams as they are poured. It shows no weight once a plunger goes in, and is off for a rinse and while the jar is in the fridge. The drawing and its camera move only with the scroll and run backwards when you scroll back; nothing plays on its own. Under `prefers-reduced-motion` no tool or camera moves and each step is simply done or not done. Without JavaScript or WebGL the drawing is left out and the written steps remain.

The third is the tip ribbon (`TipRibbon.tsx`, `t-ribbon`): two crossed yellow bands whose text drifts in opposite directions. It pauses under the cursor and on keyboard focus. Use it only for the request for a tip, once per page.

Never animated: focus rings, table rows while filtering, content on first load (the hero excepted), the ridge and price ruler while dragging, and the colours of a theme switch. Everything stops under `prefers-reduced-motion`; CSS motion gets that from `tailwind.css`, motion started in JS has to check it itself.

## Spacing Grid

All spacing is a multiple of **8 px**, with 4 px for micro gaps: `4 8 16 24 32 48 64 96 px`.
