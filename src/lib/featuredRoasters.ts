import { buildMapData } from './mapData';

// The roasteries on the homepage, chosen by the owner. The logos were taken
// from their own sites and belong to them: remove one when its owner asks. They
// stand on white, so logos made for a dark ground (Caffe4u, Grand Roastery,
// Ebenica) are inverted. Without a logo the name stands in.
const FEATURED: { name: string; logo?: string }[] = [
  { name: 'Coffeein', logo: 'coffeein' },
  { name: 'Zlaté Zrnko', logo: 'zlate-zrnko' },
  { name: '9 Grams Coffee', logo: '9-grams-coffee' },
  { name: 'Ready After', logo: 'ready-after' },
  { name: 'Caffe4u', logo: 'caffe4u' },
  { name: 'Suca Roastery', logo: 'suca-roastery' },
  { name: 'Verticcio', logo: 'verticcio' },
  { name: 'Grand Roastery', logo: 'grand-roastery' },
  { name: 'Spojka Roastery', logo: 'spojka-roastery' },
  { name: 'Kaffa Roastery', logo: 'kaffa-roastery' },
  { name: 'Concept Coffee Roasters', logo: 'concept-coffee-roasters' },
  { name: 'Goriffee', logo: 'goriffee' },
  { name: 'Green Plantation' },
  { name: 'Ebenica Coffee', logo: 'ebenica-coffee' },
  { name: 'Surfin Bird', logo: 'surfin-bird' },
];

// Whether we track one comes from roasters.yaml, so its badge can't go stale. A
// roastery that has left both files is left out here too.
export function featuredRoasters() {
  const all = new Map(buildMapData({ all: true }).markers.flatMap((m) => m.roasters.map((r) => [r.name, r] as const)));
  return FEATURED.flatMap((f) => {
    const roaster = all.get(f.name);
    return roaster ? [{ ...f, url: roaster.url, tracked: roaster.scrapeStatus === undefined }] : [];
  });
}
