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
  // The coffees that match all but the price, and those of them within it.
  count: number;
  within: number;
  // null: no limit, the handle rests at its end.
  floor: number | null;
  limit: number | null;
  onChange: (floor: number | null, limit: number | null) => void;
}

// One or two coffees aren't worth narrowing down.
const MIN_FOR_HANDLE = 3;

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

function PriceFlag({
  side,
  price,
  progress,
  x,
  rulerWidth,
}: {
  side: 'left' | 'right';
  price: string;
  progress: number;
  x: number;
  rulerWidth: number;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [width, setWidth] = React.useState(44);

  React.useLayoutEffect(() => {
    const flag = ref.current;
    if (!flag) return;
    const measure = () => setWidth(flag.getBoundingClientRect().width);
    const observer = new ResizeObserver(measure);
    observer.observe(flag);
    measure();
    return () => observer.disconnect();
  }, []);

  const offset = side === 'left' ? Math.max(-width, -x) : Math.min(0, rulerWidth - x - width);
  const thumbProgress = progress * 44;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-price-flag={side}
      className="absolute top-full z-10 flex h-6 min-w-11 items-center justify-center rounded-sm bg-signpost px-1 font-sans text-sm leading-none font-bold whitespace-nowrap text-spruce tabular-nums group-focus-visible:ring-4 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background"
      style={{ left: `${thumbProgress + offset}px` }}
    >
      {price}
    </span>
  );
}

export function PriceRuler({ lang, prices, others, max, count, within, floor, limit, onChange }: Props) {
  const t = UI[lang];
  const eur = (n: number) => formatEur(n, lang);
  const n = count;
  const priced = floor !== null || limit !== null;
  const rulerRef = React.useRef<HTMLDivElement>(null);
  const [rulerWidth, setRulerWidth] = React.useState(0);

  React.useLayoutEffect(() => {
    const ruler = rulerRef.current;
    if (!ruler) return;
    const measure = () => setRulerWidth(ruler.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(ruler);
    measure();
    return () => observer.disconnect();
  }, []);

  const hasHandle = n >= MIN_FOR_HANDLE || priced;
  const range = floor === null && limit === null ? null : t.priceRange(floor === null ? null : eur(floor), limit === null ? null : eur(limit));
  // A link can hold a price beyond the ruler's end. Such a handle stands one
  // step short of it, so that moving to the end still lifts the limit.
  const shown = [Math.min(floor ?? 0, max - 0.1), limit === null ? max : Math.min(limit, max - 0.1)];
  const marks = Array.from({ length: Math.floor(max / 5) + 1 }, (_, i) => i * 5);
  // A number of the scale that a flag would cover in part is left out. 84 px: a flag and half a number.
  const covered = (m: number) => {
    const [left, right] = shown.map((price) => ((m - price) / max) * rulerWidth);
    return (left > -84 && left < 20) || (right > -20 && right < 84);
  };
  const visibleMarks = hasHandle ? marks.filter((m) => m !== 0 && m !== max && !covered(m)) : marks;
  const leftPrice = floor === null ? (lang === 'sk' ? '0 €' : '€0') : eur(floor);
  const rightPrice =
    limit === null ? (lang === 'sk' ? `${max}+ €` : `€${max}+`) : eur(limit);

  return (
    <div>
      <p className="m-0 font-display text-xl leading-tight font-bold sm:text-2xl">
        {range !== null
          ? t.rulerWithin(range, within, n)
          : prices.length === 1
            ? t.rulerOne(eur(prices[0]))
            : prices.length > 1
              ? t.rulerRange(eur(prices[0]), eur(prices[prices.length - 1]))
              : t.coffeeCount(n)}
        {range === null && hasHandle && (
          <span className="ml-2 font-sans text-sm font-normal text-muted-foreground max-sm:ml-0 max-sm:block">{t.rulerHint}</span>
        )}
      </p>

      <div ref={rulerRef} data-price-ruler className="relative mt-1 h-[50px] border-b-2 border-foreground">
        <div aria-hidden="true" className="absolute inset-0">
          <Bars prices={prices} others={others} max={max} />
          {/* What the handles leave out. */}
          <span className="absolute inset-y-0 left-0 bg-background/80" style={{ width: `${(shown[0] / max) * 100}%` }} />
          <span className="absolute inset-y-0 right-0 bg-background/80" style={{ left: `${(shown[1] / max) * 100}%` }} />
        </div>
        {hasHandle && (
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
              {
                id: 'price-floor',
                'aria-label': t.minPer100g,
                'aria-valuetext': floor === null ? t.noLimit : t.priceRange(eur(floor), null),
                className: 'group h-12 w-11 cursor-ew-resize border-0 bg-transparent p-0 shadow-none ring-0 outline-none hover:ring-0 focus-visible:ring-0',
                children: (
                  <>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-foreground"
                      style={{ left: `${(shown[0] / max) * 44 - 1}px` }}
                    />
                    <PriceFlag
                      side="left"
                      price={leftPrice}
                      progress={shown[0] / max}
                      x={(shown[0] / max) * rulerWidth}
                      rulerWidth={rulerWidth}
                    />
                  </>
                ),
              },
              {
                id: 'price-limit',
                'aria-label': t.maxPer100g,
                'aria-valuetext': limit === null ? t.noLimit : t.priceRange(null, eur(limit)),
                className: 'group h-12 w-11 cursor-ew-resize border-0 bg-transparent p-0 shadow-none ring-0 outline-none hover:ring-0 focus-visible:ring-0',
                children: (
                  <>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-foreground"
                      style={{ left: `${(shown[1] / max) * 44 - 1}px` }}
                    />
                    <PriceFlag
                      side="right"
                      price={rightPrice}
                      progress={shown[1] / max}
                      x={(shown[1] / max) * rulerWidth}
                      rulerWidth={rulerWidth}
                    />
                  </>
                ),
              },
            ]}
            className="absolute inset-0 z-10 h-full w-full [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-track]]:h-full! [&_[data-slot=slider-track]]:bg-transparent"
          />
        )}
      </div>

      <div aria-hidden="true" className="relative h-5 text-[0.8125rem]/5 text-muted-foreground tabular-nums">
        {visibleMarks.map((m) => (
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
