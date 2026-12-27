# Coffee pages take their address from the shop's own address

Every roaster and every coffee has its own page (#377), and people share, bookmark and search for such pages, so the address has to outlive what changes on it. A roaster's page is `/roasters/<slug>/`, with the slug from `roasters.yaml`. A coffee's page is below it and ends in the last part of the shop's own address for that coffee: `https://www.goriffee.com/shop/kava/kenya-kirimahiga-ab-washed/` becomes `/roasters/goriffee/kenya-kirimahiga-ab-washed/`. The rule is `coffeeSlug()` and `coffeePaths()` in `src/lib/coffeePages.ts`.

The shop's address is what already identifies a coffee in our data. It stays when the name, price or packs change, and it is unique at one roaster, readable and free of diacritics. When we introduced this, all but two of 1,665 coffees had an address of their own from this rule. Six coffees had another address at the shop in July 2026, before it moved or renumbered its pages, and all six would have kept theirs here.

- **Numbers in front of a PrestaShop address are dropped**, because they change with the default pack.
- **A product number as its own part of the address is added at the end:** Idylika's `/polozka/7570/mozaika-100/` becomes `mozaika-100-7570`. It sells every size as a separate product with the same name.
- **A shop address with nothing to read** (only an id, as at Sweet Beans Coffee) is replaced by the name under which `price_history.csv` first recorded the coffee. Rows are only ever added to that file, so a later name changes nothing.
- **When two coffees of a roaster claim one address**, the one recorded first keeps it, and the other gets six characters derived from its shop address. If the first is delisted, the second takes over the plain address and its old one becomes a 404. The two coffees that need this are pages their shops have twice.
- **`/roasters/…` clashes with no other route**; under `/coffees/` a roaster could have been called "filter".

## When a coffee leaves the shop

- **Out of stock:** the page stays and says so. The coffee is left out of every list, as before.
- **Delisted:** the page is gone and its address answers with a real 404, so search engines drop it. The 404 page recognises the address and leads to that roaster's other coffees.

## Considered options

- **The coffee's name in the address**: rejected. Shops rewrite names ("- 20 %", a new harvest, a new weight), and every change would break the links.
- **A stored list of addresses, written by the scrape**: the only rule that also survives a shop that renames its own address, but it is one more file for the scrape to maintain. The shop's old and new address look like two coffees to the scrape anyway.
- **Keeping a page for every coffee ever sold**, built from `price_history.csv`: possible later without changing any address. Rejected for now, because that file has only the name and prices, and includes things that were never coffee.
