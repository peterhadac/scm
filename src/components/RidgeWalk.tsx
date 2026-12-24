import * as React from 'react';
import { ArrowUpRightIcon } from 'lucide-react';
import { cn } from 'cn';
import { Slider } from '@/components/ui/slider';
import { formatEur, type Lang } from '@/lib/i18n';

// The homepage ridge: every bag of coffee as one step, sorted by price per
// 100 g, so the catalogue draws its own height profile. A slider laid over
// the whole ridge walks a signpost along it.
export interface RidgeCoffee {
  name: string;
  url: string;
  roaster: string;
  price: number;
  weight: number;
  per100g: number;
}

const GRID = [5, 10];

const T = {
  en: {
    heading: (from: string, to: string) => `The climb from ${from} to ${to}`,
    hint: 'Each step is one coffee, by price per 100 g. Drag to walk the ridge.',
    slider: 'Walk through the coffees by price per 100 g',
    cheaper: (n: number, total: number) => `${n} of ${total} coffees cost less`,
    newTab: '(opens in a new tab)',
  },
  sk: {
    heading: (from: string, to: string) => `Výstup od ${from} po ${to}`,
    hint: 'Každý schod je jedna káva podľa ceny za 100 g. Potiahnite a prejdite sa po hrebeni.',
    slider: 'Prechádzajte kávy podľa ceny za 100 g',
    cheaper: (n: number, total: number) => `Lacnejších káv: ${n} z ${total}`,
    newTab: '(otvorí sa na novej karte)',
  },
};

export default function RidgeWalk({ lang, coffees }: { lang: Lang; coffees: RidgeCoffee[] }) {
  const t = T[lang];
  const n = coffees.length;
  const [step, setStep] = React.useState(Math.floor(n / 2));
  // Percent of the chart's height; the dearest coffee reaches the top.
  const top = coffees[n - 1].per100g;
  const height = (value: number) => (value / top) * 100;
  const eur = (value: number) => formatEur(value, lang);

  const ridge = React.useMemo(
    () => `M0 100${coffees.map((c, i) => `V${(100 - height(c.per100g)).toFixed(2)}H${i + 1}`).join('')}V100Z`,
    [coffees],
  );

  const here = coffees[step];
  const facesLeft = step >= n / 2;
  const cheaper = coffees.filter((c) => c.per100g < here.per100g).length;

  return (
    <section aria-labelledby="ridge-heading" className="relative left-1/2 w-screen -translate-x-1/2 overflow-hidden">
      <div className="mx-auto max-w-6xl px-4 pt-16 sm:px-6 lg:pt-24">
        <h2 id="ridge-heading" className="m-0 max-w-[14ch] text-[clamp(3rem,6vw,5rem)] leading-[0.9]">
          {t.heading(eur(coffees[0].per100g), eur(top))}
        </h2>
        <p className="mt-4 mb-0 max-w-[36ch] text-muted-foreground">{t.hint}</p>
      </div>

      <div className="group relative h-80 lg:-mt-32 lg:h-[28rem]">
        <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full">
          <path d={ridge} className="fill-spruce dark:fill-muted" />
          <rect x={step} width={1} y={100 - height(here.per100g)} height={height(here.per100g)} className="fill-signpost" />
        </svg>
        {GRID.filter((euros) => euros < top).map((euros) => (
          <span
            key={euros}
            aria-hidden="true"
            className="absolute right-0 left-1/2 border-t border-dashed border-input/60 pr-4 text-right text-sm text-muted-foreground max-lg:hidden"
            style={{ bottom: `${height(euros)}%` }}
          >
            <span className="bg-background px-1">{eur(euros)}</span>
          </span>
        ))}

        {/* The signpost: a pole on the current step, its plate turned towards
            the longer way ahead so it never leaves the screen. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-1 -translate-x-1/2 bg-foreground"
          style={{
            left: `${((step + 0.5) / n) * 100}%`,
            bottom: `${Math.min(height(here.per100g), 60)}%`,
            height: '7rem',
          }}
        >
          <span
            className={cn(
              'absolute top-2 flex h-14 items-center bg-signpost font-display text-4xl font-bold whitespace-nowrap text-spruce tabular-nums group-focus-within:bg-ring group-focus-within:text-background',
              facesLeft ? 'signpost-left right-0 pr-4' : 'signpost left-0 pl-4',
            )}
          >
            {eur(here.per100g)}
          </span>
        </div>

        <Slider
          value={[step]}
          onValueChange={([value]) => setStep(value)}
          max={n - 1}
          thumbProps={{
            'aria-label': t.slider,
            'aria-valuetext': `${eur(here.per100g)}, ${here.name}, ${here.roaster}`,
            className: 'opacity-0',
          }}
          className="absolute inset-0 h-full cursor-ew-resize touch-pan-y [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-track]]:bg-transparent"
        />
      </div>

      <div className="bg-spruce text-white dark:bg-muted">
        <div className="mx-auto flex min-h-32 max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-2 px-4 py-6 sm:px-6">
          <div className="min-w-0">
            <a
              href={here.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-display text-3xl leading-tight font-bold underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-signpost"
            >
              {here.name}
              <ArrowUpRightIcon aria-hidden="true" className="t-learn-arrow ml-1 inline size-5" />
              <span className="sr-only"> {t.newTab}</span>
            </a>
            <p className="m-0 text-white/80">
              {here.roaster} · {eur(here.price)} / {here.weight} g
            </p>
          </div>
          <p className="m-0">{t.cheaper(cheaper, n)}</p>
        </div>
      </div>
    </section>
  );
}
