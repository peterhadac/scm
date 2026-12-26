# No AI in extraction

Every product page used to be read by a language model through OpenRouter. We decided to read pages with fixed extraction rules instead, and to use AI only offline, to help a person write better rules for pages the rules couldn't read. An exhausted credit balance stopped whole scrape runs (all data froze from 2026-12-24), and the model also got facts wrong unnoticed: it cached real coffees as `not_a_product` and stored prices the page never stated.

## Considered options

- **Model as a fallback for pages the rules can't read**: rejected. It keeps the paid dependency, and hides the pages that need a better rule.
- **One hand-written parser per roaster**: rejected. Most shops run on five platforms, so shared rules plus optional CSS selectors in `roasters.yaml` cover them.

## Consequences

- A fact the page doesn't state is never guessed. The coffee is flagged as incomplete and stays off the site until a rule finds the fact, so some coffees the model used to publish disappear. One that was published keeps its last good facts for 21 days first.
- Tasting notes, brewing recommendations and the taste ratings are dropped: they are free text that fixed rules can't read reliably.
