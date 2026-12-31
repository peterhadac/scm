import { buildMapData } from './mapData';

// The roasteries on the homepage, chosen by the owner. Only ones we scrape, and
// only with their original logo, never recoloured, redrawn or replaced by the
// name. The logos were taken from their own sites and belong to them: remove
// one when its owner asks. `invert` is the owner's one exception: Grand Roastery
// publishes only a white logo, so it is shown in black to be seen on white.
const FEATURED: { name: string; logo: string; invert?: boolean }[] = [
  { name: 'Coffeein', logo: 'coffeein' },
  { name: 'Zlaté Zrnko', logo: 'zlate-zrnko' },
  { name: '9 Grams Coffee', logo: '9-grams-coffee' },
  { name: 'Ready After', logo: 'ready-after' },
  { name: 'Caffe4u', logo: 'caffe4u' },
  { name: 'Suca Roastery', logo: 'suca-roastery' },
  { name: 'Verticcio', logo: 'verticcio' },
  { name: 'Grand Roastery', logo: 'grand-roastery', invert: true },
  { name: 'Spojka Roastery', logo: 'spojka-roastery' },
  { name: 'Kaffa Roastery', logo: 'kaffa-roastery' },
  { name: 'Concept Coffee Roasters', logo: 'concept-coffee-roasters' },
  { name: 'Goriffee', logo: 'goriffee' },
];

// One that has left roasters.yaml is left out here too.
export function featuredRoasters() {
  const tracked = new Set(buildMapData().markers.flatMap((m) => m.roasters.map((r) => r.name)));
  return FEATURED.filter((f) => tracked.has(f.name));
}
