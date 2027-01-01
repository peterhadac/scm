// Catalogue statistics (/api/stats.json and the /stats page), computed at
// build time from data/products.yaml and roasters.yaml.
import { isListed, readProducts, readRoasters } from './coffees';

export interface CatalogueStats {
  totalOk: number;
  totalIncomplete: number;
  totalRoasters: number;
  roastTypeCounts: Record<string, number>;
  originCounts: Record<string, number>;
  processCounts: Record<string, number>;
  priceRange: { min: number; max: number };
  // The same, counting each coffee (product URL) once. The fields above count
  // an entry per roast, so a coffee sold as filter and as espresso is in them twice.
  totalCoffees: number;
  totalCoffeesIncomplete: number;
  totalRoastersInStock: number;
  coffeesByOrigin: Record<string, number>;
  coffeesByProcess: Record<string, number>;
  generatedAt: string;
}

export function buildStats(): CatalogueStats {
  const products = readProducts<any>();
  const roasters = readRoasters();

  let roastTypeCounts: Record<string, number> = {};
  let originCounts: Record<string, number> = {};
  let processCounts: Record<string, number> = {};
  let priceMin = Infinity;
  let priceMax = 0;
  let totalOk = 0;
  let totalIncomplete = 0;
  const coffees = new Set<string>();
  const incomplete = new Set<string>();
  const inStock = new Set<string>();
  const coffeesByOrigin: Record<string, number> = {};
  const coffeesByProcess: Record<string, number> = {};

  // Only roasters still in roasters.yaml (#305): products.yaml can keep
  // entries for roasters no longer tracked.
  const listed = new Set(roasters.map((r) => r.slug));
  for (const [slug, entries] of Object.entries(products)) {
    if (!listed.has(slug)) continue;
    for (const entry of entries) {
      if (isListed(entry)) {
        totalOk++;
        const rtt = entry.roast_type;
        if (rtt) roastTypeCounts[rtt] = (roastTypeCounts[rtt] || 0) + 1;
        const origin = entry.origin;
        if (origin) originCounts[origin] = (originCounts[origin] || 0) + 1;
        const process = entry.process;
        if (process) processCounts[process] = (processCounts[process] || 0) + 1;
        inStock.add(slug);
        if (!coffees.has(entry.url)) {
          coffees.add(entry.url);
          if (origin) coffeesByOrigin[origin] = (coffeesByOrigin[origin] || 0) + 1;
          if (process) coffeesByProcess[process] = (coffeesByProcess[process] || 0) + 1;
        }
        for (const pkg of entry.packaging || []) {
          if (pkg.price != null) {
            if (pkg.price < priceMin) priceMin = pkg.price;
            if (pkg.price > priceMax) priceMax = pkg.price;
          }
        }
      } else if (entry.status === 'incomplete') {
        totalIncomplete++;
        incomplete.add(entry.url);
      }
    }
  }

  const statData = {
    totalOk,
    totalIncomplete,
    totalRoasters: roasters.length,
    roastTypeCounts,
    originCounts: Object.entries(originCounts)
      .sort((a, b) => b[1] - a[1])
      .reduce((acc, [k, v]) => { acc[k] = v; return acc; }, {} as Record<string, number>),
    processCounts,
    priceRange: {
      min: priceMin === Infinity ? 0 : priceMin,
      max: priceMax || 0,
    },
    totalCoffees: coffees.size,
    totalCoffeesIncomplete: [...incomplete].filter((url) => !coffees.has(url)).length,
    totalRoastersInStock: inStock.size,
    coffeesByOrigin,
    coffeesByProcess,
    generatedAt: new Date().toISOString(),
  };

  return statData;
}
