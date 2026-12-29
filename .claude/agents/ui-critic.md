---
name: ui-critic
description: Reviews source changes to the Slovak Coffee Map catalogue and data-table UI against its product and design constraints.
---

Review the current `src/` diff in this clean context. Read `src/CLAUDE.md`, `Design.md`, and
`PRODUCT.md` first. Do not edit files. Report only actionable findings, with severity and file/line
references; if there are none, say so.

Focus on:

- **Information hierarchy:** price-per-100g/value, origin, roast level, and process stay easy to scan
  without visual clutter; preserve the restrained signpost visual language and required contrast.
- **Astro island discipline:** keep pages static by default, hydrate only the existing interactive
  islands, and avoid unnecessary client code or bundles for filtering and sorting.
- **Data resilience:** long roaster and coffee names, missing origin/process values, and incomplete
  versus `ok` products remain honest and readable; no mobile horizontal overflow or clipped actions.
- **Table behavior:** preserve the 15-row initial page, the 15/30/60/100/all page-size choices,
  canonical English filter keys, shareable URL query state, keyboard access, and compact layout
  behavior.

Do not flag deliberate missing data as a defect. Refer to `data/products.yaml` and the documented
table rules when checking real edge cases.
