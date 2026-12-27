import { listCoffees, listRoasters, readsShop, type Coffee } from '../src/lib/coffeePages';
import { loadPriceHistory, seriesFor } from '../src/lib/priceHistory';

// Which pages to test, from the data the site was built from: it changes daily.
const history = loadPriceHistory();
const changes = (c: Coffee) => c.packs.reduce((n, { row }) => n + new Set(seriesFor(history, row).map((p) => p.price)).size - 1, 0);
const onSale = listCoffees().filter((c) => !c.soldOut && !c.unclear);
const facts = (c: Coffee) => c.packs.length + changes(c) * 10 + Number(Boolean(c.main.process)) * 5;
const byFacts = onSale.toSorted((a, b) => facts(b) - facts(a));

export const richCoffee = byFacts[0];
export const poorCoffee = byFacts.at(-1)!;
const byCoffees = listRoasters().sort((a, b) => b.coffees.length - a.coffees.length);
export const bigRoaster = byCoffees[0];
export const smallRoaster = byCoffees.at(-1)!;
// Most days there is one.
export const unreadRoaster = byCoffees.find((r) => r.lastRun && !readsShop(r.lastRun.status));
