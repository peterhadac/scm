import * as React from 'react';
import { cn } from 'cn';
import BrewTimer from '@/components/BrewTimer';
import { TextLink } from '@/components/TextLink';
import { Badge } from '@/components/ui/badge';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  brewTimes,
  C40_CLICK_MICRONS,
  COFFEE_G,
  filterRecipe,
  PROCESS_MICRONS,
  PROCESS_TEMP,
  PROCESSES,
  ROAST_MICRONS,
  ROAST_TEMP,
  ROASTS,
  START_MICRONS,
  TASTE_MICRONS,
  TASTES,
  type Choice,
} from '@/lib/filterRecipe';
import { formatEur, localizedProcess, type Lang } from '@/lib/i18n';

const T = {
  en: {
    taste: 'How should this cup taste?',
    roast: 'How dark is the roast?',
    process: 'How was it processed?',
    unknown: 'Not on the bag? Keep washed.',
    options: {
      bright: ['Bright', 'Juicy, citrus, like tea'],
      sweet: ['Sweet', 'Round, caramel, ripe fruit'],
      full: ['Full', 'Heavy, chocolate, nuts'],
      light: ['Light', 'Pale brown, dry surface'],
      medium: ['Medium', 'Milk chocolate brown'],
      dark: ['Dark', 'Dark brown, often oily'],
    },
    recipe: 'Your V60 recipe',
    water: 'Water from the kettle',
    grind: 'Grind',
    c40: (n: number) => `About ${n} clicks on a Comandante C40. Other grinders start from a different zero, so find your usual V60 setting and move by the steps below.`,
    coffees: { washed: 'Washed filter coffees', honey: 'Honey filter coffees', natural: 'Natural filter coffees', anaerobic: 'Anaerobic filter coffees' },
    coffeesNote: (shown: number, all: number) => `The ${shown} cheapest per 100 g, one per roaster, of ${all}. Shops rarely say how dark the roast is, so check before you buy.`,
    newTab: '(opens in a new tab)',
    fine: 'fine',
    coarse: 'coarse',
    start: 'start at',
    amounts: 'Coffee and water',
    pours: 'Pours',
    prepare: `Rinse the paper filter, add ${COFFEE_G} g of coffee and level it.`,
    poursNote: { bright: 'A bigger first pour keeps it bright.', sweet: 'A smaller first pour makes it sweeter.', full: 'More pours at the end make it stronger.' },
  },
  sk: {
    taste: 'Ako má chutiť táto káva?',
    roast: 'Ako tmavo je upražená?',
    process: 'Ako bola spracovaná?',
    unknown: 'Nie je to na obale? Nechajte prvú možnosť.',
    options: {
      bright: ['Svieža', 'Šťavnatá, citrusová, ako čaj'],
      sweet: ['Sladká', 'Vyvážená, karamel, zrelé ovocie'],
      full: ['Plná', 'Hutná, čokoláda, orechy'],
      light: ['Svetlo', 'Svetlohnedé, suché zrná'],
      medium: ['Stredne', 'Hnedé ako mliečna čokoláda'],
      dark: ['Tmavo', 'Tmavohnedé, často mastné'],
    },
    recipe: 'Váš recept na V60',
    water: 'Voda z kanvice',
    grind: 'Mletie',
    c40: (n: number) => `Asi ${n} klikov na Comandante C40. Iné mlynčeky majú inú nulu, preto začnite svojím bežným nastavením na V60 a posúvajte ho o kroky nižšie.`,
    coffees: { washed: 'Premyté kávy na filter', honey: 'Honey kávy na filter', natural: 'Naturálne kávy na filter', anaerobic: 'Anaeróbne kávy na filter' },
    coffeesNote: (shown: number, all: number) => `Najlacnejšie za 100 g, jedna z každej pražiarne: ${shown} z ${all}. Obchody málokedy uvádzajú stupeň praženia, overte si ho pred kúpou.`,
    newTab: '(otvorí sa v novej karte)',
    fine: 'jemné',
    coarse: 'hrubé',
    start: 'základ',
    amounts: 'Káva a voda',
    pours: 'Zalievanie',
    prepare: `Prepláchnite papierový filter, nasypte ${COFFEE_G} g kávy a zarovnajte ju.`,
    poursNote: { bright: 'Väčšie prvé zaliatie zachová sviežosť.', sweet: 'Menšie prvé zaliatie pridá sladkosť.', full: 'Viac zaliatí na konci pridá silu.' },
  },
};

export interface MatchingCoffees {
  count: number;
  cheapest: { name: string; roaster: string; url: string; per100g: number }[];
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

// `run` changes with every choice, which sends the beam down again; `step` is
// the stop it leaves from.
interface Beam {
  step: number;
  run: string;
}
const at = (step: number) => ({ '--i': step }) as React.CSSProperties;

// Water, so it is the brew pages' water colour: pale on the dark line, deep on the light one.
function BeamStop({ step, run }: Beam) {
  return <span key={run} aria-hidden="true" style={at(step)} className="t-beam-stop pointer-events-none absolute -inset-px rounded-md border-4 border-water" />;
}

// The way down from one choice to the next: every option still open is a thin
// line, the one taken is thick. They turn only below the question, so it never
// cuts a curve.
function Route({ from, to, step, run, className, children }: { from: [number, number]; to: [number, number]; className?: string; children?: React.ReactNode } & Beam) {
  const x = ([i, count]: [number, number]) => ((i + 0.5) / count) * 100;
  const line = (i: number) => `M${x(from)} 0V50C${x(from)} 80 ${x([i, to[1]])} 70 ${x([i, to[1]])} 100`;
  return (
    <div className={cn('relative grid h-28 content-start justify-center pt-3', className)}>
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" fill="none">
        {Array.from({ length: to[1] }, (_, i) => (
          <path key={i} d={line(i)} vectorEffect="non-scaling-stroke" className="stroke-input" strokeWidth="1" />
        ))}
        <path key={line(to[0])} d={line(to[0])} vectorEffect="non-scaling-stroke" className="t-route stroke-foreground" strokeWidth="5" />
      </svg>
      <svg key={run} aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style={at(step)} className="t-beam absolute inset-0 size-full" fill="none">
        <path d={line(to[0])} vectorEffect="non-scaling-stroke" className="stroke-[#9cc9c5] dark:stroke-water" strokeWidth="5" />
      </svg>
      {children}
    </div>
  );
}

function Fork<V extends string>({ labelledBy, options, value, onChange, render, step, run }: {
  labelledBy: string;
  options: readonly V[];
  value: V;
  onChange: (value: V) => void;
  render: (option: V) => React.ReactNode;
} & Beam) {
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={value}
      onValueChange={(v) => onChange(v as V)}
      className="gap-2"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <RadioGroupItem key={o} value={o} className="relative min-h-14 px-1 py-3 text-center sm:px-3">
          {render(o)}
          {o === value && <BeamStop step={step} run={run} />}
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}

// Digits are keyed by value, so only the ones that changed move.
function Figure({ value }: { value: number }) {
  return (
    <span className="tabular-nums">
      {[...String(value)].map((d, i) => (
        <span key={`${i}${d}`} className="t-digit" style={{ '--i': i } as React.CSSProperties}>{d}</span>
      ))}
    </span>
  );
}

function Fact({ term, why, children }: { term: string; why?: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-white/25 py-4">
      <dt className="text-sm">{term}</dt>
      <dd className="m-0">
        <div className="font-display text-5xl leading-none font-extrabold">{children}</div>
        {why && <p key={why} className="t-soft m-0 mt-2 text-sm">{why}</p>}
      </dd>
    </div>
  );
}

const BEANS = 14;

export default function FilterRecipe({ lang, coffees }: { lang: Lang; coffees: Record<Choice['process'], MatchingCoffees> }) {
  const t = T[lang];
  const [choice, setChoice] = React.useState<Choice>({ taste: 'sweet', roast: 'light', process: 'washed' });
  const { taste, roast, process } = choice;
  const recipe = filterRecipe(choice);
  const times = brewTimes(recipe);
  const run = `${taste}${roast}${process}`;
  const matching = coffees[process];
  const ratio = (recipe.water / COFFEE_G).toLocaleString(lang, { maximumFractionDigits: 1 });
  const processLabel = (p: Choice['process']) => localizedProcess(p, lang) ?? p;

  // "start at 24, light −2, bright +2": only the choices that moved it.
  const why = (start: string, changes: [string, number][]) =>
    [start, ...changes.filter(([, n]) => n !== 0).map(([label, n]) => `${label.toLowerCase()} ${signed(n)}`)].join(', ');

  // Same scale as the brew pages' grindBand: 22 clicks ≈ 0.4, 37 ≈ 0.9.
  const grindAt = (recipe.microns / C40_CLICK_MICRONS - 10) / 30;

  const card = (o: keyof typeof t.options) => (
    <>
      <span className="block font-display text-2xl leading-none font-bold sm:text-3xl">{t.options[o][0]}</span>
      <span className="mt-1 block text-sm leading-snug max-sm:hidden">{t.options[o][1]}</span>
    </>
  );
  const question = 'relative m-0 bg-background px-3 text-center text-2xl sm:text-3xl';

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <h1 id="q-taste" className="m-0 mb-8 text-center">{t.taste}</h1>
          <Fork step={0} run={run} labelledBy="q-taste" options={TASTES} value={taste} onChange={(v) => setChoice({ ...choice, taste: v })} render={card} />
          <Route step={0} run={run} from={[TASTES.indexOf(taste), 3]} to={[ROASTS.indexOf(roast), 3]}>
            <h2 id="q-roast" className={question}>{t.roast}</h2>
          </Route>
          <Fork step={1} run={run} labelledBy="q-roast" options={ROASTS} value={roast} onChange={(v) => setChoice({ ...choice, roast: v })} render={card} />
          <Route step={1} run={run} from={[ROASTS.indexOf(roast), 3]} to={[PROCESSES.indexOf(process), 4]}>
            <h2 id="q-process" className={question}>{t.process}</h2>
          </Route>
          <Fork
            step={2}
            run={run}
            labelledBy="q-process"
            options={PROCESSES}
            value={process}
            onChange={(v) => setChoice({ ...choice, process: v })}
            render={(p) => (
              <Badge variant={p === 'anaerobic' ? 'process' : p} className="max-w-full text-inherit max-sm:flex-col max-sm:gap-1 sm:text-base">
                {processLabel(p)}
              </Badge>
            )}
          />
          <Route step={2} run={run} from={[PROCESSES.indexOf(process), 4]} to={[0, 1]} className="h-20 lg:hidden">
            <p className="relative m-0 bg-background px-2 text-sm text-muted-foreground">{t.unknown}</p>
          </Route>
          <p className="m-0 mt-4 text-center text-sm text-muted-foreground max-lg:hidden">{t.unknown}</p>
        </div>

        <section aria-labelledby="recipe" className="relative rounded-md bg-spruce p-6 text-white lg:sticky lg:top-24 short:static dark:bg-muted">
          <BeamStop step={3} run={run} />
          <h2 id="recipe" className="m-0 mb-4">{t.recipe}</h2>
          <p role="status" className="sr-only">
            {`${recipe.temp} °C, ${recipe.microns} µm, ${COFFEE_G} g : ${recipe.water} g`}
          </p>
          <dl className="m-0">
            <Fact
              term={t.water}
              why={why(`${t.options[roast][0]} ${ROAST_TEMP[roast]} °C`, [[processLabel(process), PROCESS_TEMP[process]]])}
            >
              <Figure value={recipe.temp} /> °C
            </Fact>
            <Fact
              term={t.grind}
              why={why(`${t.start} ${START_MICRONS} µm`, [
                [t.options[taste][0], TASTE_MICRONS[taste]],
                [t.options[roast][0], ROAST_MICRONS[roast]],
                [processLabel(process), PROCESS_MICRONS[process]],
              ])}
            >
              <Figure value={recipe.microns} /> µm
              {/* The bean from the logo, finest to coarsest, as on the brew pages. */}
              <svg aria-hidden="true" viewBox="0 0 300 30" className="mt-3 block h-auto w-full">
                {Array.from({ length: BEANS }, (_, i) => {
                  const p = i / (BEANS - 1);
                  return (
                    <g key={i} transform={`translate(${12 + p * 276} 15) rotate(30) scale(${(2 + p * 9) / 37})`}>
                      <ellipse rx="30" ry="37" className={cn('t-hover', Math.abs(p - grindAt) < 0.6 / (BEANS - 1) ? 'fill-white' : 'fill-white/25')} />
                      <path d="M0 -37C-12 -25 -12 -13 0 0C12 13 12 25 0 37" fill="none" strokeWidth="7" className="stroke-spruce dark:stroke-muted" />
                    </g>
                  );
                })}
              </svg>
              <span aria-hidden="true" className="flex justify-between font-sans text-sm leading-normal font-normal">
                <span>{t.fine}</span>
                <span>{t.coarse}</span>
              </span>
              <span className="mt-2 block font-sans text-sm leading-normal font-normal">{t.c40(recipe.microns / C40_CLICK_MICRONS)}</span>
            </Fact>
            <Fact term={`${t.amounts}, 1:${ratio}`}>
              {COFFEE_G} g + <Figure value={recipe.water} /> g
            </Fact>
            <div className="border-t border-white/25 pt-4">
              <dt className="text-sm">{t.pours}</dt>
              <dd className="m-0">
                <ol className="m-0 mt-2 flex list-none gap-1 p-0">
                  {recipe.pours.map((p) => (
                    <li key={p.at} className="t-resize min-w-0 basis-0 text-sm tabular-nums" style={{ flexGrow: p.grams }}>
                      <span className="flex h-10 items-center justify-center bg-water font-display text-xl font-bold">{p.grams} g</span>
                      {clock(p.at)}
                    </li>
                  ))}
                </ol>
                <p key={taste} className="t-soft m-0 mt-2 text-sm">{t.poursNote[taste]}</p>
              </dd>
            </div>
          </dl>
        </section>
      </div>
      {/* A different recipe is a different brew, so the clock starts over. */}
      <BrewTimer
        key={`${taste}${roast}`}
        lang={lang}
        times={times}
        method={[t.prepare, ...times.steps.map((s) => s.text[lang])]}
        servings={[[1, COFFEE_G, recipe.water]]}
      />
      {matching.count > 0 && (
        <section aria-labelledby="coffees" className="mt-12">
          <h2 id="coffees" className="m-0">{t.coffees[process]}</h2>
          <p className="mt-4 mb-4 max-w-[60ch] text-muted-foreground">{t.coffeesNote(matching.cheapest.length, matching.count)}</p>
          <ul key={process} className="t-soft m-0 list-none p-0">
            {matching.cheapest.map((c) => (
              <li key={c.url} className="flex items-baseline justify-between gap-4 border-t py-3">
                <span className="min-w-0">
                  <TextLink href={c.url} className="font-medium">
                    {c.name}
                    <span className="sr-only"> {t.newTab}</span>
                  </TextLink>
                  <span className="block text-sm text-muted-foreground">{c.roaster}</span>
                </span>
                <span className="shrink-0 tabular-nums"><span className="font-display text-2xl font-bold">{formatEur(c.per100g, lang)}</span> / 100 g</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
