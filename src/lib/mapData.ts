// Build-time data for the roaster map (issue #59). Coordinates are
// city-level (town centre, ~4 decimal places) from a hand-maintained table
// — deliberately no geocoding API: the city list is tiny, changes rarely,
// and a build must not depend on a third-party service. A roaster appears
// on the map when roasters.yaml gives it metadata.city AND that city is in
// CITY_COORDS; everything else lands in `unmapped` so the page can say so
// instead of silently omitting them.
import { flattenProducts, loadYaml } from './coffees';

export type ScrapeStatus = 'not-allowed' | 'planned' | 'unrecorded';

export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  'Banská Bystrica': { lat: 48.7354, lng: 19.1457 },
  Bardejov: { lat: 49.2927, lng: 21.2756 },
  Bernolákovo: { lat: 48.199, lng: 17.3 },
  Bošany: { lat: 48.5833, lng: 18.2833 },
  Bratislava: { lat: 48.1486, lng: 17.1077 },
  Brezno: { lat: 48.8053, lng: 19.641 },
  'Chorvátsky Grob': { lat: 48.2276, lng: 17.29 },
  Detva: { lat: 48.5596, lng: 19.4206 },
  'Dolná Súča': { lat: 48.958, lng: 18.0331 },
  'Dubnica nad Váhom': { lat: 48.96, lng: 18.1708 },
  'Dunajská Lužná': { lat: 48.0835, lng: 17.2607 },
  'Dunajská Streda': { lat: 47.9956, lng: 17.6163 },
  Galanta: { lat: 48.191, lng: 17.7271 },
  Golianovo: { lat: 48.2436, lng: 18.1874 },
  Hlohovec: { lat: 48.4279, lng: 17.7988 },
  Humenné: { lat: 48.935, lng: 21.902 },
  Hurbanovo: { lat: 47.8761, lng: 18.1983 },
  'Ivanka pri Dunaji': { lat: 48.1886, lng: 17.2578 },
  'Kalná nad Hronom': { lat: 48.1997, lng: 18.5185 },
  Kamanová: { lat: 48.4737, lng: 18.1004 },
  Komárno: { lat: 47.7633, lng: 18.1283 },
  Košice: { lat: 48.7164, lng: 21.2611 },
  'Kostolná pri Dunaji': { lat: 48.1849, lng: 17.4337 },
  Krupina: { lat: 48.3527, lng: 19.0692 },
  Krušetnica: { lat: 49.3762, lng: 19.3396 },
  Levice: { lat: 48.2163, lng: 18.6001 },
  'Lietavská Lúčka': { lat: 49.1752, lng: 18.7222 },
  'Liptovský Mikuláš': { lat: 49.0842, lng: 19.6122 },
  Lučenec: { lat: 48.3304, lng: 19.6634 },
  Malinovo: { lat: 48.1549, lng: 17.2964 },
  Martin: { lat: 49.0725, lng: 18.9292 },
  Modra: { lat: 48.3357, lng: 17.3088 },
  Myjava: { lat: 48.754, lng: 17.565 },
  Nitra: { lat: 48.313, lng: 18.0895 },
  'Nové Mesto nad Váhom': { lat: 48.757, lng: 17.831 },
  'Nové Zámky': { lat: 47.9862, lng: 18.1631 },
  Ostratice: { lat: 48.6476, lng: 18.2759 },
  Partizánske: { lat: 48.6265, lng: 18.3718 },
  Pezinok: { lat: 48.2855, lng: 17.2702 },
  Piešťany: { lat: 48.5905, lng: 17.8271 },
  Poprad: { lat: 49.0542, lng: 20.2976 },
  'Považská Bystrica': { lat: 49.1159, lng: 18.447 },
  Prešov: { lat: 48.9986, lng: 21.2339 },
  Prievidza: { lat: 48.7718, lng: 18.6235 },
  Rožňava: { lat: 48.6621, lng: 20.5329 },
  Ružomberok: { lat: 49.0816, lng: 19.3034 },
  Šahy: { lat: 48.0741, lng: 18.9495 },
  Šamorín: { lat: 48.0276, lng: 17.3116 },
  Senec: { lat: 48.2199, lng: 17.397 },
  Senica: { lat: 48.6788, lng: 17.3662 },
  Sereď: { lat: 48.2889, lng: 17.7309 },
  Skalica: { lat: 48.8461, lng: 17.2288 },
  'Spišská Nová Ves': { lat: 48.9435, lng: 20.563 },
  'Štefanov nad Oravou': { lat: 49.3619, lng: 19.5428 },
  Šurany: { lat: 48.0861, lng: 18.1868 },
  'Stará Ľubovňa': { lat: 49.3002, lng: 20.6889 },
  'Svätý Anton': { lat: 48.4222, lng: 18.9415 },
  Topoľčany: { lat: 48.5613, lng: 18.1704 },
  Trebišov: { lat: 48.6286, lng: 21.7202 },
  Trenčín: { lat: 48.8923, lng: 18.0387 },
  Trnava: { lat: 48.3709, lng: 17.5872 },
  Tvrdošín: { lat: 49.3341, lng: 19.5554 },
  'Veľké Zálužie': { lat: 48.2986, lng: 17.9767 },
  Vlčany: { lat: 48.0378, lng: 17.9527 },
  'Vranov nad Topľou': { lat: 48.8884, lng: 21.6848 },
  'Žiar nad Hronom': { lat: 48.591, lng: 18.8501 },
  Žilina: { lat: 49.2231, lng: 18.7394 },
  Zvolen: { lat: 48.5783, lng: 19.1247 },
};

interface RoasterEntry {
  name: string;
  slug: string;
  url: string;
  metadata?: { city?: string };
}

export interface MapRoaster {
  name: string;
  /** Missing when the roastery has no website of its own. */
  url?: string;
  /** Missing for a roastery we don't scrape. */
  coffeeCount?: number;
  scrapeStatus?: ScrapeStatus;
}

export interface CityMarker {
  city: string;
  lat: number;
  lng: number;
  roasters: MapRoaster[];
}

export interface MapData {
  markers: CityMarker[];
  unmapped: MapRoaster[];
}

function otherScrapeStatus(status?: string): ScrapeStatus {
  if (status === undefined) return 'unrecorded';
  if (status === 'not-allowed' || status === 'planned' || status === 'unrecorded') return status;
  throw new Error(`Unknown scrape_status in other-roasters.yaml: ${status}`);
}

// Anchor of a town's entry in the list on the map page.
export const townSlug = (city: string) =>
  city.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

function readRoasters<T>(file: string): T[] {
  const data = loadYaml<unknown>(file);
  if (typeof data !== 'object' || data === null || !Array.isArray((data as { roasters?: unknown }).roasters)) {
    throw new Error(`Failed to load ${file}: invalid data structure`);
  }
  return (data as { roasters: T[] }).roasters;
}

/** `all` adds the roasteries we don't scrape (other-roasters.yaml). */
export function buildMapData({ all = false } = {}): MapData {
  const roasters = readRoasters<RoasterEntry>('roasters.yaml');

  // Distinct products (not tiers) per roaster display name.
  const countByRoaster = new Map<string, Set<string>>();
  for (const row of flattenProducts()) {
    let urls = countByRoaster.get(row.roaster);
    if (!urls) {
      urls = new Set();
      countByRoaster.set(row.roaster, urls);
    }
    urls.add(row.url);
  }

  const byCity = new Map<string, MapRoaster[]>();
  const unmapped: MapRoaster[] = [];
  const place = (entry: MapRoaster, city?: string) => {
    if (city && CITY_COORDS[city]) {
      const group = byCity.get(city);
      if (group) group.push(entry);
      else byCity.set(city, [entry]);
    } else {
      unmapped.push(entry);
    }
  };
  for (const r of roasters) {
    place({ name: r.name, url: r.url, coffeeCount: countByRoaster.get(r.name)?.size ?? 0 }, r.metadata?.city);
  }
  if (all) {
    for (const { name, url, city, scrape_status } of readRoasters<{
      name: string;
      url?: string;
      city: string;
      scrape_status?: string;
    }>('other-roasters.yaml')) {
      place({ name, url, scrapeStatus: otherScrapeStatus(scrape_status) }, city);
    }
  }

  const markers = [...byCity.entries()]
    .map(([city, group]) => ({
      city,
      ...CITY_COORDS[city],
      roasters: group.sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.city.localeCompare(b.city));
  unmapped.sort((a, b) => a.name.localeCompare(b.name));
  return { markers, unmapped };
}
