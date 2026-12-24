# Content classification fix

Goal: only coffee on the site, each coffee under the roast type its roaster states.
Everything is in `scraper/scrape.py` unless noted. No new dependencies, no site/UI changes.

## What the audit found (2026-12-24, live pages vs `data/products.yaml`)

| Problem | Example | Root cause |
|---|---|---|
| Non-coffee listed | Callebaut horká čokoláda, Cascara | No keyword; and when the model declines a page that has an old entry, the old entry is kept forever |
| Real coffee rejected | Peru … Cajamarca (`"caj"` = tea) | `is_coffee` matches substrings |
| Capsules under filter | 9 Grams Capsule Nespresso Brazil | Model's `roast_type` beats the product name |
| Espresso under filter | Milkyway **espresso blend**; Kaan India Kaapi ("Vhodná na espresso"); most of 9 Grams | Model probably reads the *grind* selector ("V60", "Mletá na filter") as roast type |
| One roast shown, two sold | Concept (`Praženie: Filter` / `Praženie: Espresso`), Epera (`attribute_pa_prazenie`) | Structured variation tiers are never split by roast type |
| Wrong €/100g on multipacks | "Balíček DOBRODRUH 3 x 200g" stored as 200 g | `parse_weight` ignores "3 x" |
| Blend filed under one country | "Espresso Blend Brazil / India" → Brazil | First country alias wins |

## Task 1: scraper rules (test first, in `scraper/test_scrape.py`)

1. **`is_coffee(name)`**: compare on `strip_diacritics(name.lower())`, matching at a word start
   (`(?<![a-z0-9])`), so the diacritic duplicates in `NON_COFFEE_KEYWORDS` go away. Three groups:
   - stems (prefix match, inflections allowed): existing equipment/voucher/etc. words, plus
     `callebaut`, `cascara`, `matcha`, `rooibos`, `natierk`.
   - whole words (also need a word end): `scale`, `mug`, `vahy`, `vaha`, `ecm`, `tonic`, and other short ones
     that could start a coffee name.
   - food words that are also tasting notes: whole words `cokolada`, `kakao`, `caj`, `punc`, `sirup`.
     Non-coffee ONLY if the name has no whole word from `kava, coffee, espresso, arabica, arabika, robusta,
     blend, zmes, zrnkova` and no country alias. The nominative matters: "s čokoládou" / "v čokoláde" is a flavour.
   - Must keep: "Zrnková káva Guatemala – 100 % arabica s čokoládou a citrusom", "Brazília chocolate - výberová -
     espresso", "Casa del Caffe CHOCOLAT zrnková káva 1 kg", "Bolívia Yungas – zrnková káva s jablkom v čokoláde",
     "Peru Mestiza Cajamarca", "Kapsule Guatemala", "Costa Rica Escalera".
   - Must drop: "Callebaut horká čokoláda 2kg", "Callebaut mliečna čokoláda 2kg sweet", "Horúca čokoláda",
     "Biely čaj", "CASCARA - čaj z kávových čerešní", "CASCARA COSTA-RICA HACIENDA SONORA", "Ecm Classika Pid",
     "NITRO COLD BREW TONIC". All existing `is_coffee` tests stay green.
2. **Purge old entries**: at the top of `process_roaster`, turn every `ok`/`incomplete` prior whose name fails
   `is_coffee` into a `not_a_product` entry (`url`, `status`, `last_seen`, `page_hash`; one per URL). It must hold
   on every return path, including `failed`/`needs_js`, and when the model declines.
3. **Roast type precedence**, applied in `normalize_product`:
   1. format in the name: capsule / drip bag
   2. name says exactly one of espresso / filter (both = no signal)
   3. `hints.roast_type`
   4. today's `normalize_roast_type(...)` chain (model, process, name, category hint)

   A split group's own roast type (step 5) beats 2 to 4: pass it explicitly. Today a WooCommerce hint would
   overwrite both halves of a split. `normalize_roast_type()` itself keeps its behaviour and tests.
4. **`extract_stated_roast_type(soup)`**: WooCommerce attribute row first (existing function), else the label in
   the page text (`soup.get_text(" ")`, diacritics stripped, lowercased, whitespace collapsed; do not mutate the soup).
   - labels: `profil prazenia`, `prazenie`, `kava vhodna na`, `vhodna na`, `vhodna priprava`,
     `odporucana priprava`, `sposob pripravy`, `priprava`, `pouzitie`
   - the value must follow directly: optional `:`/`-`, optional `vyberte moznost`, `na`, `moderne`, `tradicne`,
     then a method. First method listed wins. espresso, moka/mokka/kotogo, pakovy → espresso;
     filter, v60, chemex, aeropress, zalievan…, prekvapk… → filter. `omni`, or a roast label naming both → `"omni"`: listed under filter and espresso (user decision).
   - a grind selector ("Mletie … Espresso V60/Batch brew", "Mletá na filter") must give `None`.
   - use it for `Hints.roast_type` in `process_roaster`.
5. **Split structured tiers**: in `normalize_products`, when `hints.variation_tiers` exist and EVERY tier's variant
   matches `^(prazenie[^:]*:)?\s*(moderne|tradicne)?\s*(espresso|filter)\b` (diacritics stripped), group by that roast
   type and emit one entry per group. The rest of the label, if any, stays as `variant`. If any tier does not match
   (grind options), behave as today.
   In `extract_woocommerce_variations`: prefer a `prazenie` attribute as the variant axis, and when its value is `""`
   (WooCommerce "any") emit one tier per option of the matching `<select name="attribute_pa_prazenie">`.
6. **Multipacks**: `parse_weight("3 x 200g")` → 600 (also `3x200g`, `4x250 g`, `×`). In `normalize_product`, if the
   name says N x W and a tier's weight is W, use N*W.
7. **`normalize_origin`**: match aliases at a word start ("Chinchiná" is not China). Two or more distinct countries
   in `raw`, or in a name that has a blend keyword → `"Blend"`.
8. **Prompt** (`EXTRACT_PRODUCT_TOOL` and `EXTRACT_SYSTEM_PROMPT`): add chocolate, cocoa, cascara, syrups to the
   "isn't drinking coffee" lists; tell `roast_type` never to infer from grind options.
9. `SCHEMA_VERSION = 23` with a comment line, so existing entries are re-extracted on the next run.

## Task 2: one-off data clean-up (script stays outside the repo)

Apply the new functions to `data/products.yaml` so the site is right before the next scrape. No LLM.
Cached live HTML: `/tmp/scm-audit/html/<md5(url)>`. For each `ok`/`incomplete` entry: purge non-coffee; split
tiers by variant; fix multipack weights; recompute origin from the name; set `roast_type` from name, then page label
(a URL already stored as two entries keeps its two roast types). An `incomplete` entry whose only missing field was
`roast_type` and now has one becomes `ok`. Leave `last_seen`, `page_hash`, `schema_version` alone.
Validate every entry with `validate_entry`; save with `save_products`. Report a before/after list of every changed coffee.

## Task 3: docs

`CLAUDE.md` and `Architecture.md`: roast type precedence, non-coffee rules, purge, tier splitting, multipacks,
multi-country blends. Short edits to the existing sections, no new ones.

## Verify

`pytest`, `pnpm build`, `pnpm test:e2e`; then check that no non-coffee is in `dist/coffees.json` and spot-check
changed roast types against the cached pages.
