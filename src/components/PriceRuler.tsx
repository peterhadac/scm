import * as React from 'react';
import { Slider } from '@/components/ui/slider';
import { UI, formatEur, type Lang } from '@/lib/i18n';

// "What should this cost?", and the answer to "what will I pay?": how
// many coffees cost what per 100 g, with a handle that sets the most you'd
// pay. The ruler starts at zero and has the same length on every page, so the
// bars visibly move between, say, espresso and decaf.
export interface RulerData {
  // €/100 g, cheapest first: this page's coffees, and every bag we list.
  prices: number[];
  others: number[];
  max: number;
}

interface Props extends RulerData {
  lang: Lang;
  // null: no limit, the handle rests at the right end.
  limit: number | null;
  onLimitChange: (limit: number | null) => void;
}

// One or two coffees aren't worth narrowing down.
const MIN_FOR_HANDLE = 3;

// Bars of €0.50, after Range Histogram (https://21st.dev/@tinkerers-labs).
const BINS_PER_EURO = 2;

// This page's coffees in front of every bag we list, on one scale.
const Bars = React.memo(function Bars({ prices, others, max }: RulerData) {
  const count = (values: number[]) => {
    const bins = new Array<number>(max * BINS_PER_EURO).fill(0);
    for (const v of values) bins[Math.min(Math.floor(v * BINS_PER_EURO), bins.length - 1)]++;
    return bins;
  };
  const own = count(prices);
  const all = count(others);
  const tallest = Math.max(...own, ...all);
  const height = (n: number) => (n === 0 ? 0 : `max(3px, ${((n / tallest) * 100).toFixed(1)}%)`);
  return (
    <div className="flex h-full gap-px">
      {own.map((n, i) => (
        <span key={i} className="relative flex-1">
          <span className="absolute inset-x-0 bottom-0 bg-input/40" style={{ height: height(all[i]) }} />
          <span className="absolute inset-x-0 bottom-0 bg-foreground" style={{ height: height(n) }} />
        </span>
      ))}
    </div>
  );
});

export function PriceRuler({ lang, prices, others, max, limit, onLimitChange }: Props) {
  const t = UI[lang];
  const eur = (n: number) => formatEur(n, lang);
  const n = prices.length;
  if (n === 0) return null;

  const hasHandle = n >= MIN_FOR_HANDLE;
  const within = limit === null ? n : prices.filter((p) => p <= limit).length;
  const marks = Array.from({ length: Math.floor(max / 5) + 1 }, (_, i) => i * 5);

  return (
    <div>
      <p className="m-0 font-display text-xl leading-tight font-bold sm:text-2xl">
        {limit !== null
          ? t.rulerWithin(eur(limit), within, n)
          : n === 1
            ? t.rulerOne(eur(prices[0]))
            : t.rulerRange(eur(prices[0]), eur(prices[n - 1]))}
        {limit === null && hasHandle && (
          <span className="ml-2 font-sans text-sm font-normal text-muted-foreground max-sm:ml-0 max-sm:block">{t.rulerHint}</span>
        )}
      </p>

      <div className="relative mt-2 h-11 border-b-2 border-foreground">
        <div aria-hidden="true" className="absolute inset-0">
          <Bars prices={prices} others={others} max={max} />
          {limit !== null && (
            <span className="absolute inset-y-0 right-0 bg-background/80" style={{ left: `${(limit / max) * 100}%` }} />
          )}
        </div>
        {hasHandle && (
          // Wider than the ruler by half a handle on each side, so the
          // handle's middle lands exactly on the price it stands for.
          <Slider
            value={[limit ?? max]}
            onValueChange={([value]) => onLimitChange(value >= max ? null : value)}
            max={max}
            step={0.1}
            thumbProps={{
              id: 'price-limit',
              'aria-label': t.maxPer100g,
              'aria-valuetext': limit === null ? t.noLimit : t.upTo(eur(limit)),
              // A grip: two lines on a yellow plate.
              className:
                'h-9 w-6 cursor-ew-resize rounded-sm border-2 border-spruce bg-signpost bg-[linear-gradient(90deg,transparent_6px,#10291f_6px_8px,transparent_8px_12px,#10291f_12px_14px,transparent_14px)] shadow-none',
            }}
            className="absolute inset-y-0 -left-3 h-full w-[calc(100%+1.5rem)] touch-pan-y [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-track]]:h-full! [&_[data-slot=slider-track]]:bg-transparent"
          />
        )}
      </div>

      <div aria-hidden="true" className="relative h-5 text-xs text-muted-foreground tabular-nums">
        {marks.map((m) => (
          <span
            key={m}
            className={`absolute top-0.5 whitespace-nowrap ${m === max ? '-translate-x-full' : m > 0 ? '-translate-x-1/2' : ''}`}
            style={{ left: `${(m / max) * 100}%` }}
          >
            {lang === 'sk' ? `${m} €` : `€${m}`}
          </span>
        ))}
      </div>
    </div>
  );
}
