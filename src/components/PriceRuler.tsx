import * as React from 'react';
import { Slider } from '@/components/ui/slider';
import { priceBins } from '@/lib/coffeeTable';
import { UI, formatEur, type Lang } from '@/lib/i18n';

// "What should this cost?", and the answer to "what will I pay?": how
// many coffees cost what per 100 g, with two handles that set the least and the
// most you'd pay. The ruler starts at zero and has the same length on nearly every page, so
// the bars visibly move between, say, espresso and decaf. The last bar holds
// every dearer coffee too (rulerEnd).
export interface RulerData {
  // €/100 g of this page's coffees, cheapest first.
  prices: number[];
  // Every bag we list, as priceBins().
  others: number[];
  max: number;
}

interface Props extends RulerData {
  lang: Lang;
  // null: no limit, the handle rests at its end.
  floor: number | null;
  limit: number | null;
  onChange: (floor: number | null, limit: number | null) => void;
}

// One or two coffees aren't worth narrowing down.
const MIN_FOR_HANDLE = 3;

// Two lines on a yellow plate, with a thin yellow edge that closes its shape on
// the dark theme.
const GRIP =
  'h-9 w-6 cursor-ew-resize rounded-sm border-2 border-spruce bg-signpost bg-[linear-gradient(90deg,transparent_6px,#10291f_6px_8px,transparent_8px_12px,#10291f_12px_14px,transparent_14px)] shadow-[0_0_0_1px_var(--color-signpost)]';

// This page's coffees in front of every bag we list, on one scale. After Range
// Histogram (https://21st.dev/@tinkerers-labs).
const Bars = React.memo(function Bars({ prices, others: all, max }: RulerData) {
  const own = priceBins(prices, max);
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

export function PriceRuler({ lang, prices, others, max, floor, limit, onChange }: Props) {
  const t = UI[lang];
  const eur = (n: number) => formatEur(n, lang);
  const n = prices.length;
  if (n === 0) return null;

  const hasHandle = n >= MIN_FOR_HANDLE;
  const range = floor === null && limit === null ? null : t.priceRange(floor === null ? null : eur(floor), limit === null ? null : eur(limit));
  const within = prices.filter((p) => p >= (floor ?? 0) && p <= (limit ?? Infinity)).length;
  // A link can hold a price beyond the ruler's end. Such a handle stands one
  // step short of it, so that moving to the end still lifts the limit.
  const shown = [Math.min(floor ?? 0, max - 0.1), limit === null ? max : Math.min(limit, max - 0.1)];
  const marks = Array.from({ length: Math.floor(max / 5) + 1 }, (_, i) => i * 5);

  return (
    <div>
      <p className="m-0 font-display text-xl leading-tight font-bold sm:text-2xl">
        {range !== null
          ? t.rulerWithin(range, within, n)
          : n === 1
            ? t.rulerOne(eur(prices[0]))
            : t.rulerRange(eur(prices[0]), eur(prices[n - 1]))}
        {range === null && hasHandle && (
          <span className="ml-2 font-sans text-sm font-normal text-muted-foreground max-sm:ml-0 max-sm:block">{t.rulerHint}</span>
        )}
      </p>

      <div className="relative mt-2 h-11 border-b-2 border-foreground">
        <div aria-hidden="true" className="absolute inset-0">
          <Bars prices={prices} others={others} max={max} />
          {/* What the handles leave out. */}
          <span className="absolute inset-y-0 left-0 bg-background/80" style={{ width: `${(shown[0] / max) * 100}%` }} />
          <span className="absolute inset-y-0 right-0 bg-background/80" style={{ left: `${(shown[1] / max) * 100}%` }} />
        </div>
        {hasHandle && (
          // Wider than the ruler by half a handle on each side, so the
          // handle's middle lands exactly on the price it stands for.
          <Slider
            value={shown}
            onValueChange={([low, high]) =>
              onChange(
                // A handle that didn't move keeps its price, also one beyond the ruler.
                low === shown[0] ? floor : low <= 0 ? null : low,
                high === shown[1] ? limit : high >= max ? null : high,
              )
            }
            max={max}
            step={0.1}
            thumbProps={[
              { id: 'price-floor', 'aria-label': t.minPer100g, 'aria-valuetext': floor === null ? t.noLimit : t.priceRange(eur(floor), null), className: GRIP },
              { id: 'price-limit', 'aria-label': t.maxPer100g, 'aria-valuetext': limit === null ? t.noLimit : t.priceRange(null, eur(limit)), className: GRIP },
            ]}
            className="absolute inset-y-0 -left-3 h-full w-[calc(100%+1.5rem)] [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-track]]:h-full! [&_[data-slot=slider-track]]:bg-transparent"
          />
        )}
      </div>

      <div aria-hidden="true" className="relative h-5 text-[0.8125rem]/5 text-muted-foreground tabular-nums">
        {marks.map((m) => (
          <span
            key={m}
            className={`absolute top-0.5 whitespace-nowrap ${m === max ? '-translate-x-full' : m > 0 ? '-translate-x-1/2' : ''}`}
            style={{ left: `${(m / max) * 100}%` }}
          >
            {lang === 'sk' ? `${m}${m === max ? '+' : ''} €` : `€${m}${m === max ? '+' : ''}`}
          </span>
        ))}
      </div>
    </div>
  );
}
