# How blends and coffees for both roasts are stored

Each entry in `data/products.yaml` has one `origin` and one `roast_type`, the values the site filters by. A blend has no single source country, so its origin is the word `Blend`, and the countries its page names go into `blend_origins`, which is shown but not filtered by (#91). A coffee sold for both filter and espresso gets one entry per roast type, because each roast can have its own packs and prices. An omni roast also gets both entries, by the owner's decision (#311), unless the shop files it under espresso and not under filter. Some shops write "omni" for how dark a coffee is, and don't recommend it for filter: Coffee Sheep's espresso blend Sheepresso is one.

## Considered options

- **No origin on a blend**: rejected. The coffee would count as incomplete and stay off the site, although no fact is missing.
- **Several countries in `origin`**: rejected. `origin` is the key the origin filter matches, so it stays a single value.
- **One entry for both roasts**: rejected. With one `roast_type` per entry, it would lose half the packs or mix the prices of two roasts.

## Consequences

- Two entries can share a URL. Count coffees by URL, not by entry; the weekly digest once reported 18 cheaper coffees instead of 10 (#324).
- A page that lists suitable brew methods is not describing an omni roast. The first method named decides the roast type.
- A coffee whose own page files it under both the filter and the espresso category gets both entries, when nothing else states its roast (#388).
- Countries in `blend_origins` go through the same alias list as `origin`, and one that isn't on the list is dropped.
