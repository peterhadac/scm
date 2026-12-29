# Improving extraction rules

For a page in the latest "Flagged coffees" issue, or one the rules read wrong. Terms are in [`GLOSSARY.md`](../GLOSSARY.md); why there is no AI in the scrape is in [ADR 0001](./adr/0001-no-ai-in-extraction.md).

Run from the repo root. Keep `--pages` pointed at one directory outside the repo: pages are fetched once and reused, so shops aren't hit again.

1. **Record the baseline.**
   `uv run --directory scraper python compare_rules.py --discover --pages /tmp/pages --report /tmp/before.md`
   Add `--only NAME` for one shop. Done when the report has a row for every shop you may affect; a rule in `rules.py` or `discovery.py` can affect all of them.
2. **See what the rules saw.**
   `uv run --directory scraper python compare_rules.py --pages /tmp/pages --url URL`
   Done when you can quote the words on the page that state the missing fact. If no words state it, and for a roast the shop has no separate espresso and filter listings either (step 3.1), the flag is correct: add the page to `data/checked_pages.yaml` and stop.
3. **Make the smallest change that reads it**, trying in this order:
   1. `roast_type_urls` in `roasters.yaml`, when the shop has separate espresso and filter listings. This alone settled 24 of Incuple's 26 missing roasts.
   2. `selectors` in `roasters.yaml`, when only that shop's markup is unusual.
   3. An alias in `data/coffee_origins.yaml`, for a region that lies in one country and is not also a variety name (Sidamo is both).
   4. A shared rule in `rules.py`.
4. **Save the page as a test.** Add it to `scraper/fixtures/` with an expected row in `test_rules.py`. Trim scripts, styles, long marketing text, reviews and contact details. Read the expected facts off the live page, not off the rule's output. Done when the test fails without your change and passes with it.
5. **Compare again** into `/tmp/after.md` and diff the two reports. Done when every changed line is explained and each new price matches its page.
6. **Changed what is kept or dropped, not only what is read?** Do a full trial run on a copy of the data (about 10 minutes):
   `uv run --directory scraper python scrape.py --data-dir /tmp/trial --flagged-report /tmp/trial/flagged.md`
   Then compare `/tmp/trial/products.yaml` with `data/products.yaml`. Done when you can explain every coffee that left the site.

## Gotchas

- **The stored data is not the truth.** Entries with a `page_hash` were read by the old AI extraction, which invented prices and rejected real coffees. A "differs" line can mean the rule is right. The page decides.
- **A coffee's name can be a place it isn't from**, and a shop can contradict itself. Conflicting origins stay flagged.
- **Grind options look like roast types.** "Mletá na filter" says how it is ground.
- **403 only on GitHub.** Shoptet shops sometimes refuse GitHub's servers and answer elsewhere. The rules are not the cause.
