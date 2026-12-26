import * as React from 'react';
import { PauseIcon, PlayIcon, RotateCcwIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import type { Lang } from '@/lib/i18n';
import type { BrewTimes } from '@/lib/recipes';

const T = {
  en: { heading: 'Brew along', start: 'Start timer', pause: 'Pause', resume: 'Resume', reset: 'Reset', scale: 'Time' },
  sk: { heading: 'Pripravujte s časovačom', start: 'Spustiť časovač', pause: 'Pozastaviť', resume: 'Pokračovať', reset: 'Vynulovať', scale: 'Čas' },
};

const TICKS = 60;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Counts up, because recipes say when to pour ("by 1:15"), not how long is left.
export default function BrewTimer({ lang, times }: { lang: Lang; times: BrewTimes }) {
  const t = T[lang];
  const { total, steps, done } = times;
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

  const step = steps.findLast((s) => s.at <= elapsed)!;

  return (
    <section aria-labelledby="timer" className="mt-16">
      <h2 id="timer" className="m-0">{t.heading}</h2>
      <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-4">
        <p role="timer" className="m-0 min-w-[2.2em] font-display text-8xl leading-none font-extrabold tabular-nums">
          {clock(elapsed)}
        </p>
        {/* Changes only with the step, so that is all a screen reader hears. */}
        <p role="status" className="m-0 min-w-0 flex-1 basis-60 text-xl leading-snug sm:text-2xl">
          {finished ? done[lang] : step.text[lang]}
        </p>
        <div className="flex gap-2">
          {!finished && (
            <Button type="button" className="h-12 px-6 text-base" onClick={toggle}>
              {running ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
              {running ? t.pause : elapsed > 0 ? t.resume : t.start}
            </Button>
          )}
          {elapsed > 0 && (
            <Button type="button" variant="outline" className="h-12 px-6 text-base" onClick={reset}>
              <RotateCcwIcon aria-hidden="true" />
              {t.reset}
            </Button>
          )}
        </div>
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
            <span className="mt-1 text-sm tabular-nums">{clock(at)}</span>
          </span>
        ))}
      </div>
    </section>
  );
}
