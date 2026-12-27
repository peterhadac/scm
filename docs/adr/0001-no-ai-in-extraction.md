# No AI in extraction

Every product page used to be read by a language model through OpenRouter. We decided to read pages with fixed extraction rules instead, and to use AI only offline, to help a person write better rules for pages the rules couldn't read. An exhausted credit balance stopped whole scrape runs (all data froze from 2026-12-24), and the model also got facts wrong unnoticed: it cached real coffees as `not_a_product` and stored prices the page never stated.

## Considered options

- **Model as a fallback for pages the rules can't read**: rejected. It keeps the paid dependency, and hides the pages that need a better rule.
- **One hand-written parser per roaster**: rejected. Most shops run on five platforms, so shared rules plus optional CSS selectors in `roasters.yaml` cover them.

## Consequences

- A fact the page doesn't state is never guessed. The coffee is flagged as incomplete and stays off the site until a rule finds the fact, so some coffees the model used to publish disappear. One that was published keeps its last good facts for 21 days first.
  - **Note, 2026-12-27 (#373):** the roast type is now the one exception. Shops often state only how dark a coffee is, which kept 76 coffees off the site although everything needed to buy them was known. A coffee missing nothing else is published as "Roast not stated". It is still never guessed, still flagged, and never on a page that promises a roast.
- Tasting notes, brewing recommendations and the taste ratings are dropped: they are free text that fixed rules can't read reliably.
