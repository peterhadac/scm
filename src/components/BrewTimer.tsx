import * as React from 'react';
import { PauseIcon, PlayIcon, RotateCcwIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import type { Lang } from '@/lib/i18n';
import { clock, pouredAt, scaleText, type BrewTimes } from '@/lib/recipes';

const T = {
  en: { heading: 'Brew along', start: 'Start timer', pause: 'Pause', resume: 'Resume', reset: 'Reset', water: 'Water', cups: 'How many cups?', amounts: (c: number, w: number) => `${c} g coffee, ${w} g water`, locked: 'Reset the timer to change it.' },
  sk: { heading: 'Pripravujte s časovačom', start: 'Spustiť časovač', pause: 'Pozastaviť', resume: 'Pokračovať', reset: 'Vynulovať', water: 'Voda', cups: 'Koľko šálok?', amounts: (c: number, w: number) => `${c} g kávy, ${w} g vody`, locked: 'Ak ho chcete zmeniť, vynulujte časovač.' },
};

const TICKS = 60;

// Counts up, because recipes say when to pour ("by 1:15"), not how long is left.
export default function BrewTimer({ lang, times, method, servings }: {
  lang: Lang;
  times: BrewTimes;
  method: string[];
  // [cups, coffee in g, water in g]
  servings: [number | string, number, number][];
}) {
  const t = T[lang];
  const { total, steps, done } = times;
  const [picked, setPicked] = React.useState(0);
  const [, coffee, allWater] = servings[picked];
  const scale = allWater / times.pours.at(-1)!.grams;
  const pours = times.pours.map((p) => ({ ...p, grams: Math.round(p.grams * scale) }));
  const amounts = (text: string) => scaleText(text, coffee, scale);
  // Seconds from finished runs, plus when the current run began: read off the
  // clock each time, so a throttled background tab doesn't lose time.
  const [banked, setBanked] = React.useState(0);
  const [startedAt, setStartedAt] = React.useState<number | null>(null);
  const [now, setNow] = React.useState(0);

  const running = startedAt !== null;
  const elapsed = Math.min(total, banked + (running ? Math.max(0, now - startedAt) / 1000 : 0));
  const finished = elapsed >= total;

  React.useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [running]);

  React.useEffect(() => {
    if (!running || !finished) return;
    setBanked(total);
    setStartedAt(null);
  }, [running, finished, total]);

  function toggle() {
    const time = Date.now();
    if (running) {
      setBanked(Math.min(total, banked + (time - startedAt) / 1000));
      setStartedAt(null);
    } else {
      setNow(time);
      setStartedAt(time);
    }
  }

  function reset() {
    setBanked(0);
    setStartedAt(null);
  }

  const started = running || elapsed > 0;
  const stepIndex = steps.findLastIndex((s) => s.at <= elapsed);
  // The method's first step is the preparation, before the clock starts.
  const current = !started ? 0 : finished ? method.length - 1 : stepIndex + 1;

  const poured = pouredAt(pours, elapsed);
  // A tenth of the vessel stays empty, so the surface is always in sight.
  const level = (grams: number) => `${(grams / allWater) * 90}%`;

  // Drawn twice: dry, and as seen through the water. The surface is where
  // one is cut off and the other begins.
  const face = (wet: boolean) => (
    <>
      {pours.map(({ grams }) => (
        <span
          key={grams}
          aria-hidden="true"
          className="absolute right-0 w-10 translate-y-1/2 @max-[12rem]:hidden border-b-2 border-current sm:w-16"
          style={{ bottom: level(grams) }}
        >
          <span className="absolute right-2 bottom-0.5 text-sm font-medium whitespace-nowrap tabular-nums">{grams} g</span>
        </span>
      ))}
      {/* Never wider than the card without its padding: "0:00" is 1.6 times as wide as its font size, and the card has a border. */}
      <p
        role={wet ? undefined : 'timer'}
        className={cn('m-0 font-display text-[min(clamp(7rem,34cqw,17rem),(100cqw-5rem)/1.65)] sm:text-[min(clamp(7rem,34cqw,17rem),(100cqw-8.5rem)/1.65)] leading-[0.8] font-extrabold tabular-nums', wet && 'text-outline')}
      >
        {clock(elapsed)}
      </p>
      {/* Changes only with the step, so that is all a screen reader hears. */}
      <p role={wet ? undefined : 'status'} className="mt-6 mb-0 min-h-[2lh] max-w-[26ch] wrap-break-word text-xl leading-snug font-medium sm:text-3xl">
        {finished ? done[lang] : amounts(steps[stepIndex].text[lang])}
      </p>
      <p className="m-0 text-base tabular-nums">
        {t.water}: {Math.round(poured)} / {allWater} g
      </p>
    </>
  );
  const faceClass = 'flex flex-col justify-center py-8 pr-16 pl-4 @max-[12rem]:pr-4 sm:pr-24 sm:pl-10';

  return (
    <section aria-labelledby="timer" className="mt-12">
      <h2 id="timer" className="m-0">{t.heading}</h2>
      {servings.length > 1 && (
        <div role="group" aria-labelledby="cups" className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <span id="cups" className="text-xl font-medium">{t.cups}</span>
          <div className="flex flex-wrap gap-2">
            {servings.map(([cups], i) => (
              <Button
                key={cups}
                type="button"
                variant={i === picked ? 'default' : 'secondary'}
                aria-pressed={i === picked}
                disabled={started}
                className="size-12 text-lg tabular-nums"
                onClick={() => setPicked(i)}
              >
                {cups}
              </Button>
            ))}
          </div>
          <p className="m-0 tabular-nums">
            {t.amounts(coffee, allWater)}
            {started && <span className="block text-sm text-muted-foreground">{t.locked}</span>}
          </p>
        </div>
      )}
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 lg:grid-cols-[6fr_5fr]">
        <div className="@container min-w-0">
          <div className="relative overflow-hidden rounded-lg border bg-card" style={{ '--level': level(poured) } as React.CSSProperties}>
            <div className={faceClass}>{face(false)}</div>
            <div aria-hidden="true" data-water className={cn(faceClass, 't-pour absolute inset-0 bg-water text-white')}>
              {face(true)}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {!finished && (
              <Button type="button" className="h-auto min-h-12 max-w-full px-6 text-base whitespace-normal" onClick={toggle}>
                {running ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
                {running ? t.pause : elapsed > 0 ? t.resume : t.start}
              </Button>
            )}
            {elapsed > 0 && (
              <Button type="button" variant="secondary" className="h-auto min-h-12 max-w-full px-6 text-base whitespace-normal" onClick={reset}>
                <RotateCcwIcon aria-hidden="true" />
                {t.reset}
              </Button>
            )}
          </div>
          <div aria-hidden="true" className="relative mt-6 h-16">
            {Array.from({ length: TICKS + 1 }, (_, i) => (
              <span
                key={i}
                className={cn('absolute top-4 h-5 w-0.5 -translate-x-1/2', (i / TICKS) * total <= elapsed && elapsed > 0 ? 'bg-foreground' : 'bg-input/50')}
                style={{ left: `${(i / TICKS) * 100}%` }}
              />
            ))}
            {[...steps.map((s) => s.at), total].map((at) => (
              <span
                key={at}
                className={cn('absolute top-0 flex flex-col', at === 0 ? 'items-start' : at === total ? '-translate-x-full items-end' : '-translate-x-1/2 items-center')}
                style={{ left: `${(at / total) * 100}%` }}
              >
                <span className="h-9 w-1 bg-foreground" />
                <span className={cn('mt-1 text-sm whitespace-nowrap tabular-nums', at !== 0 && at !== total && '@max-[12rem]:hidden')}>{clock(at)}</span>
              </span>
            ))}
          </div>
        </div>
        {/* Much enlarged text: the number goes above, or long words don't fit beside it. */}
        <ol className="@container m-0 list-none p-0">
          {method.map((text, i) => (
            <li
              key={i}
              aria-current={i === current ? 'step' : undefined}
              className={cn('grid items-baseline gap-4 border-b @min-[12rem]:grid-cols-[3rem_1fr] py-4 first:pt-0', i !== current && 'text-muted-foreground')}
            >
              <span
                aria-hidden="true"
                className={cn('w-12 rounded-sm py-1 text-center font-display text-4xl leading-none font-extrabold', i === current && 'bg-primary text-primary-foreground')}
              >
                {i + 1}
              </span>
              <span className="min-w-0 wrap-break-word text-xl leading-snug">{amounts(text)}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
