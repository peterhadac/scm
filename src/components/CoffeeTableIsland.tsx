import * as React from 'react';
import {
  ArrowUpDownIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  ClockAlertIcon,
  FlagIcon,
  SearchIcon,
  SearchXIcon,
  SlidersHorizontalIcon,
  XIcon,
} from 'lucide-react';
import { cn } from 'cn';
import { TextLink } from '@/components/TextLink';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CompareTray, COMPARE_MAX } from './CompareTray';
import { MultiSelect } from './MultiSelect';
import { PriceRuler, type RulerData } from './PriceRuler';
import { fold } from '@/lib/fold';
import { UI, formatDate, formatDaysAgo, formatEur, type Lang } from '@/lib/i18n';

// One pack of one coffee.
export interface TableRowData {
  id: string;
  name: string;
  url: string;
  reportHref: string;
  roaster: string;
  origin: string;
  originLabel: string | null;
  blendComposition: string;
  process: string;
  processLabel: string | null;
  processVariant: 'washed' | 'honey' | 'natural' | 'process';
  decaf: boolean;
  roast: string;
  roastLabel: string;
  variant: string;
  weight: number | null;
  price: number;
  per100g: number | null;
  lastSeen: string;
  // First price recorded, and the sparkline if it has moved since.
  history: { first: number; since: string; points: string | null } | null;
  // Same price listed for several weights: a probable scrape error. The
  // row still shows, flagged, and sorts with the rows lacking a value.
  priceUnclear: boolean;
  best: boolean;
}

// One table row: a coffee, shown at its cheapest pack per 100 g.
interface CoffeeGroup extends TableRowData {
  options: TableRowData[];
}

interface Props {
  lang: Lang;
  title: string;
  // The country's shape on origin pages, as a path in a 120 x 120 box.
  outline: string | null;
  ruler: RulerData;
  rows: TableRowData[];
  // Set on the roast-type pages: the Roast filter is hidden, since every
  // row already shares one roast type.
  roastLocked: boolean;
  roastOptions: { value: string; label: string }[];
  summary: {
    coffees: number;
    roasters: number;
    lastUpdated: string;
    builtAt: number;
  };
}

const nameHead = (name: string) => {
  const i = name.trimEnd().lastIndexOf(' ');
  return i === -1 ? '' : name.slice(0, i + 1);
};
const nameTail = (name: string) => {
  const i = name.trimEnd().lastIndexOf(' ');
  return i === -1 ? name : name.slice(i + 1);
};

const DAY_MS = 24 * 60 * 60 * 1000;
// Over a week of missed daily scrapes: the page-level data is overdue.
const DATA_STALE_AFTER_DAYS = 8;
// Three weeks without confirming one product: its roaster's own scrape has
// been failing (issue #28), so this price may no longer hold.
const ROW_STALE_AFTER_DAYS = 21;

const daysSince = (iso: string, now: number) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? 0 : (now - t) / DAY_MS;
};

// Tracks a media query after hydration. `initial` is what the server
// renders (desktop), so server and client HTML match before it switches.
function useMediaQuery(query: string, initial: boolean) {
  const [matches, setMatches] = React.useState(initial);
  React.useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener('change', update);
    return () => mql.removeEventListener('change', update);
  }, [query]);
  return matches;
}

// "Price unclear" explanation, readable on touch (a title tooltip isn't).
function PriceUnclearBadge({ label, explanation }: { label: string; explanation: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Badge asChild variant="outline" className="cursor-help border-destructive/40 font-normal text-destructive">
          <button type="button">{label}</button>
        </Badge>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64 text-sm leading-snug">
        {explanation}
      </PopoverContent>
    </Popover>
  );
}

// "4 options": every pack this coffee is sold in.
const PackOptions = React.memo(function PackOptions({ coffee, lang }: { coffee: CoffeeGroup; lang: Lang }) {
  const t = UI[lang];
  const label = t.optionCount(coffee.options.length);
  const mixedRoasts = new Set(coffee.options.map((o) => o.roast)).size > 1;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="mt-1.5 flex w-fit rounded-full text-link max-lg:h-8 max-lg:px-3"
          aria-label={`${label}: ${coffee.name}`}
        >
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={`${label}: ${coffee.name}`}
        className="max-h-(--radix-popover-content-available-height) w-auto max-w-[calc(100vw-1rem)] overflow-y-auto p-2"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t.weight}</TableHead>
              <TableHead className="text-right">{t.price}</TableHead>
              <TableHead className="text-right">{t.per100g}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {coffee.options.map((o) => (
              <TableRow key={o.id}>
                <TableCell className="whitespace-normal tabular-nums">
                  {o.weight !== null ? `${o.weight} g` : '—'}
                  <span className="block max-w-44 text-xs text-muted-foreground">
                    {[mixedRoasts && o.roastLabel, o.variant].filter(Boolean).join(' · ')}
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatEur(o.price, lang)}</TableCell>
                <TableCell className="text-right font-bold tabular-nums">
                  {o.priceUnclear ? (
                    <span className="text-xs font-normal text-destructive">{t.priceUnclear}</span>
                  ) : o.per100g !== null ? (
                    formatEur(o.per100g, lang)
                  ) : (
                    '—'
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </PopoverContent>
    </Popover>
  );
});

// Memoized: with 600+ rows, redrawing every tick on each keystroke in the
// search field is slow enough to feel.
const CompareTick = React.memo(function CompareTick({
  id,
  checked,
  disabled,
  label,
  onToggle,
}: {
  id: string;
  checked: boolean;
  disabled: boolean;
  label: string;
  onToggle: (id: string, on: boolean) => void;
}) {
  return (
    <Checkbox
      checked={checked}
      disabled={disabled}
      onCheckedChange={(on) => onToggle(id, on)}
      aria-label={label}
      // Drawn small, pressed large.
      className="relative mt-0.5 size-5 bg-background after:absolute after:-inset-2.5"
    />
  );
});

// Quiet per-row "not confirmed lately" marker. The page-level alert above
// the table is its legend; the sr-only text carries the date.
function StaleMarker({ title, label }: { title: string; label: string }) {
  return (
    <span title={title} className="inline-flex shrink-0 text-muted-foreground">
      <ClockAlertIcon aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

type SortKey = 'name' | 'roaster' | 'origin' | 'process' | 'weight' | 'price' | 'per100g';
type FilterKey = 'roaster' | 'origin' | 'process' | 'roast';

const NO_FILTERS: Record<FilterKey, string[]> = { roaster: [], origin: [], process: [], roast: [] };
// Nothing chosen means anything goes.
const allows = (chosen: string[], value: string) => chosen.length === 0 || chosen.includes(value);

// null = the cell shows "—". Such rows stay at the bottom in either sort
// direction, so flipping a sort never surfaces a screenful of dashes first.
function sortValue(row: TableRowData, key: SortKey): number | string | null {
  switch (key) {
    case 'name':
      return row.name.toLowerCase();
    case 'roaster':
      return row.roaster.toLowerCase();
    // Sort by the displayed (localized) label, not the English key: on /sk
    // the column reads Slovak labels.
    case 'origin':
      return row.originLabel?.toLowerCase() ?? null;
    case 'process':
      return row.processLabel?.toLowerCase() ?? null;
    case 'weight':
      return row.weight;
    case 'price':
      return row.price;
    case 'per100g':
      return row.priceUnclear ? null : row.per100g;
  }
}

const trustedPer100g = (r: TableRowData) => (r.priceUnclear ? null : r.per100g) ?? Infinity;

// One row per coffee: its product page is what identifies it.
function groupByCoffee(packs: TableRowData[]): CoffeeGroup[] {
  const byUrl = new Map<string, TableRowData[]>();
  for (const p of packs) byUrl.set(p.url, [...(byUrl.get(p.url) ?? []), p]);
  return [...byUrl].map(([url, group]) => ({
    ...group.reduce((best, p) => (trustedPer100g(p) < trustedPer100g(best) ? p : best)),
    // The coffee's own id: filters can change which pack leads the row.
    id: url,
    roastLabel: [...new Set(group.map((p) => p.roastLabel).filter(Boolean))].join(' / '),
    options: group.sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0) || a.price - b.price),
  }));
}

const topOf = (el: Element) => el.getBoundingClientRect().top;

function uniqueOptions(rows: TableRowData[], key: 'roaster' | 'origin' | 'process', lang: Lang) {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const value = r[key];
    if (!value || seen.has(value)) continue;
    const label = key === 'origin' ? r.originLabel : key === 'process' ? r.processLabel : r.roaster;
    seen.set(value, label ?? value);
  }
  return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, lang));
}

export default function CoffeeTableIsland({ lang, title, outline, ruler, rows, roastLocked, roastOptions, summary }: Props) {
  const t = UI[lang];
  const eur = (n: number) => formatEur(n, lang);
  // Interactive only after hydration: #result-count stays empty in the
  // server HTML, so its text doubles as a "ready" signal (the e2e suite
  // waits on it before clicking).
  const [ready, setReady] = React.useState(false);
  // Ages are computed against the visitor's clock, not the build's: a site
  // whose scraper stops also stops rebuilding, so build-time ages would
  // freeze at "fresh". Starts at build time so server and client HTML match.
  const [now, setNow] = React.useState(summary.builtAt);
  const [query, setQuery] = React.useState('');
  const [filters, setFilters] = React.useState(NO_FILTERS);
  // Coffees ticked for comparison, in the order they were ticked.
  const [compared, setCompared] = React.useState<string[]>([]);
  const toggleCompared = React.useCallback(
    (id: string, on: boolean) =>
      setCompared((ids) => (on ? [...ids, id].slice(0, COMPARE_MAX) : ids.filter((x) => x !== id))),
    [],
  );
  const [sort, setSort] = React.useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'per100g', dir: 'asc' });
  const searchRef = React.useRef<HTMLInputElement>(null);
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLTableSectionElement>(null);
  // Row positions just before a sort, for the reorder glide below.
  const rowTops = React.useRef<Map<Element, number> | null>(null);
  // Last value of each filter: a removed chip keeps its label while it leaves.
  const [lastFilters, setLastFilters] = React.useState(filters);
  const deferredQuery = React.useDeferredValue(query);
  // The most to pay per 100 g, set on the price ruler; null = no limit.
  const [limit, setLimit] = React.useState<number | null>(null);
  const deferredLimit = React.useDeferredValue(limit);
  // Like lastFilters: the removed chip keeps its price while it leaves.
  const [lastLimit, setLastLimit] = React.useState(0);
  // Matches Tailwind's lg breakpoint, where the table gains its Roaster,
  // Process, Weight and Per 100 g columns. Content-driven: all seven
  // columns only fit from ~1024px; below that the wrapper would clip the
  // Per 100 g column.
  const isDesktop = useMediaQuery('(min-width: 1024px)', true);
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  React.useEffect(() => {
    setNow(Date.now());
    setReady(true);
  }, []);

  // Publishes the toolbar's real height as --ct-toolbar-h, so the sticky
  // column headers can tuck exactly under it (its height varies as it wraps).
  React.useEffect(() => {
    const toolbar = toolbarRef.current;
    const wrap = wrapRef.current;
    if (!toolbar || !wrap) return;
    const set = () => wrap.style.setProperty('--ct-toolbar-h', `${toolbar.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(toolbar);
    return () => ro.disconnect();
  }, []);

  const options = React.useMemo(
    () => ({
      roaster: uniqueOptions(rows, 'roaster', lang),
      origin: uniqueOptions(rows, 'origin', lang),
      process: uniqueOptions(rows, 'process', lang),
    }),
    [rows, lang],
  );

  // A ticked coffee stays in the comparison when the filters hide its row.
  const allCoffees = React.useMemo(() => groupByCoffee(rows), [rows]);

  const visible = React.useMemo(() => {
    const q = fold(deferredQuery.trim());
    const matched = rows.filter(
      (r) =>
        (!q || fold(`${r.name} ${r.roaster}`).includes(q)) &&
        allows(filters.roaster, r.roaster) &&
        allows(filters.origin, r.origin) &&
        allows(filters.process, r.process) &&
        allows(filters.roast, r.roast),
    );
    // The limit applies to the coffee's cheapest pack, so its options stay
    // complete. An unclear price can't be shown to be within the limit.
    const coffees = groupByCoffee(matched).filter((c) => deferredLimit === null || trustedPer100g(c) <= deferredLimit);
    const factor = sort.dir === 'asc' ? 1 : -1;
    return coffees.sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const diff =
        typeof va === 'string' || typeof vb === 'string'
          ? String(va).localeCompare(String(vb), lang)
          : va - vb;
      return diff * factor;
    });
  }, [rows, deferredQuery, deferredLimit, filters, sort, lang]);

  // Table sort reorder (transitions.dev): rows glide to their new place.
  // Long tables cross-fade instead: hundreds of gliding rows are only noise.
  React.useLayoutEffect(() => {
    const body = bodyRef.current;
    const before = rowTops.current;
    rowTops.current = null;
    if (!body || !before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (before.size > 50) {
      body.animate({ opacity: [0, 1] }, { duration: 250, easing: 'ease-in-out' });
      return;
    }
    const rows = [...body.children];
    // A glide still running would skew the new positions.
    for (const row of rows) for (const a of row.getAnimations()) a.cancel();
    const moves = rows.map((row) => (before.get(row) ?? topOf(row)) - topOf(row));
    rows.forEach((row, i) => {
      if (moves[i]) {
        row.animate(
          { translate: [`0 ${moves[i]}px`, '0 0'] },
          { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
    });
  }, [sort]);

  const activeFilterCount = Object.values(filters).filter((f) => f.length > 0).length;
  const anyActive = activeFilterCount > 0 || limit !== null || query.trim() !== '';

  function setFilter(key: FilterKey, value: string[]) {
    setFilters((f) => ({ ...f, [key]: value }));
    if (value.length) setLastFilters((f) => ({ ...f, [key]: value }));
  }

  function changeLimit(value: number | null) {
    setLimit(value);
    if (value !== null) setLastLimit(value);
  }

  function clearAll() {
    setQuery('');
    setLimit(null);
    setFilters(NO_FILTERS);
    searchRef.current?.focus();
  }

  function toggleSort(key: SortKey) {
    rowTops.current = new Map([...(bodyRef.current?.children ?? [])].map((row) => [row, topOf(row)]));
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  }

  const filterFields: { key: FilterKey; label: string; opts: { value: string; label: string }[] }[] = [
    { key: 'roaster', label: t.roaster, opts: options.roaster },
    { key: 'origin', label: t.origin, opts: options.origin },
    { key: 'process', label: t.process, opts: options.process },
    ...(roastLocked ? [] : [{ key: 'roast' as const, label: t.roast, opts: roastOptions }]),
  ];

  // `mobileKey`: on phones the price cell leads with €/100 g (its own column
  // is hidden there), so that header sorts by €/100 g and shows its state.
  const columns: { key: SortKey; label: string; numeric?: boolean; className?: string; mobileKey?: SortKey; mobileLabel?: string }[] = [
    { key: 'name', label: t.coffee },
    { key: 'roaster', label: t.roaster, className: 'max-lg:hidden' },
    { key: 'origin', label: t.origin, className: 'max-[520px]:hidden' },
    { key: 'process', label: t.process, className: 'max-lg:hidden' },
    { key: 'weight', label: t.weight, numeric: true, className: 'max-lg:hidden' },
    { key: 'price', label: t.price, numeric: true, mobileKey: 'per100g', mobileLabel: t.per100g },
    { key: 'per100g', label: t.per100g, numeric: true, className: 'max-lg:hidden' },
  ];

  const noData = rows.length === 0;

  const filtersTrigger = (
    <Button id="filters-toggle" type="button" variant="outline" className="h-10 bg-card">
      <SlidersHorizontalIcon aria-hidden="true" />
      {t.filters}
      {activeFilterCount > 0 && <Badge variant="secondary" className="t-pop h-5 min-w-5 px-1.5 tabular-nums">{activeFilterCount}</Badge>}
    </Button>
  );

  const filterControls = filterFields.map((f) => (
    <div key={f.key} className="flex flex-col gap-2">
      <Label
        htmlFor={`filter-${f.key}`}
        className="text-sm font-medium text-muted-foreground"
      >
        {f.label}
      </Label>
      <MultiSelect
        id={`filter-${f.key}`}
        label={f.label}
        placeholder={t.all}
        searchPlaceholder={t.findOption}
        emptyText={t.noOption}
        options={f.opts}
        value={filters[f.key]}
        onChange={(value) => setFilter(f.key, value)}
        inSheet
        className="h-11 w-full text-base font-normal"
      />
    </div>
  ));
  const dataAgeDays = summary.lastUpdated ? daysSince(summary.lastUpdated, now) : 0;
  const dataStale = dataAgeDays > DATA_STALE_AFTER_DAYS;
  // When the whole table is overdue the alert above it says so once; the
  // clock then only marks rows that are older than the last update.
  const isRowStale = (r: TableRowData) =>
    Boolean(r.lastSeen) &&
    daysSince(r.lastSeen, now) > ROW_STALE_AFTER_DAYS &&
    (!dataStale || r.lastSeen < summary.lastUpdated);
  const staleMarker = (r: TableRowData) =>
    isRowStale(r) ? (
      <StaleMarker title={t.staleTitle(formatDate(r.lastSeen, lang))} label={t.staleAriaLabel(formatDate(r.lastSeen, lang))} />
    ) : null;

  // "from" only where another pack really costs more per 100 g.
  const fromLabel = (c: CoffeeGroup) =>
    c.options.some((o) => !o.priceUnclear && o.per100g !== null && o.per100g > trustedPer100g(c)) ? (
      <span className="text-xs font-normal text-muted-foreground">{t.from}</span>
    ) : null;

  const trimmedQuery = query.trim();
  // On desktop the filter buttons show their own value, so only the price
  // limit, set further up, needs a chip.
  const chips = [
    {
      key: 'limit',
      open: limit !== null,
      label: t.upTo(eur(limit ?? lastLimit)),
      remove: () => setLimit(null),
    },
    ...(isDesktop ? [] : filterFields).map((f) => {
      const value = filters[f.key].length ? filters[f.key] : lastFilters[f.key];
      return {
        key: f.key,
        open: filters[f.key].length > 0,
        label: `${f.label}: ${f.opts.filter((o) => value.includes(o.value)).map((o) => o.label).join(', ')}`,
        remove: () => setFilter(f.key, []),
      };
    }),
  ];
  const emptyTitle = noData
    ? t.emptyNoData
    : trimmedQuery && (activeFilterCount > 0 || limit !== null)
      ? t.emptySearchAndFilters
      : trimmedQuery
        ? t.emptySearch(trimmedQuery)
        : t.emptyFiltered;
  const sortColumnLabel = columns.find((c) => c.key === sort.key)?.label ?? '';

  return (
    <div ref={wrapRef} className="flex flex-col gap-3">
      {/* One short band: the table below is what people came for. */}
      <div className="mb-1 grid items-end gap-x-12 gap-y-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="flex items-end justify-between gap-4">
          <h1 className="m-0 text-5xl leading-[0.95]">{title}</h1>
          {outline && (
            <svg viewBox="0 0 120 120" aria-hidden="true" className="size-16 shrink-0 lg:size-24">
              <path d={outline} className="fill-foreground" />
            </svg>
          )}
        </div>
        <PriceRuler lang={lang} {...ruler} limit={limit} onLimitChange={changeLimit} />
      </div>

      {/* Each "·" belongs to the item after it, so a wrapped line never
          ends on a dangling separator. */}
      <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        <strong className="font-medium text-foreground">{t.coffeeCount(summary.coffees)}</strong>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true">·</span>
          <strong className="font-medium text-foreground">{t.packCount(rows.length)}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true">·</span>
          <strong className="font-medium text-foreground">{t.roasterCount(summary.roasters)}</strong>
        </span>
        {/* Overdue data gets the alert below instead, once. */}
        {summary.lastUpdated && !dataStale && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true">·</span>
            <span aria-hidden="true" className="size-2 rounded-full bg-trail-green motion-safe:animate-pulse" />
            <time dateTime={summary.lastUpdated} title={formatDate(summary.lastUpdated, lang)}>
              {t.updatedAgo(formatDaysAgo(dataAgeDays, lang))}
            </time>
          </span>
        )}
      </p>

      {dataStale && (
        <Alert className="border-0 border-l-4 border-destructive py-2 [&>svg]:text-destructive">
          <ClockAlertIcon aria-hidden="true" />
          <AlertDescription className="text-foreground">
            <p className="m-0">{t.staleAlertBody(formatDaysAgo(dataAgeDays, lang))}</p>
          </AlertDescription>
        </Alert>
      )}

      <div
        ref={toolbarRef}
        className="sticky top-[var(--site-header-h,5rem)] z-10 border-b bg-background py-2 short:static"
      >
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          {/* One row, to keep the sticky toolbar short: the placeholder names
              the field, the label is for screen readers. */}
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <Label
              htmlFor="filter-search"
              className="sr-only"
            >
              {t.search}
            </Label>
            <div className="relative w-full sm:w-64 lg:w-56">
              <SearchIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={searchRef}
                id="filter-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                autoComplete="off"
                aria-describedby="result-count"
                className="h-10 bg-card pl-9 text-base lg:text-sm [&::-webkit-search-cancel-button]:appearance-none"
              />
            </div>
          </div>

          {/* One button per filter, naming what it filters until something is
              chosen. The CSS hides them on phones before hydration does. */}
          {isDesktop ? (
            <div role="group" aria-label={t.filters} className="flex min-w-0 flex-1 gap-2 max-lg:hidden">
              {filterFields.map((f) => (
                <MultiSelect
                  key={f.key}
                  id={`filter-${f.key}`}
                  label={f.label}
                  placeholder={f.label}
                  searchPlaceholder={t.findOption}
                  emptyText={t.noOption}
                  options={f.opts}
                  value={filters[f.key]}
                  onChange={(value) => setFilter(f.key, value)}
                  className="max-w-40 min-w-0 flex-1"
                />
              ))}
            </div>
          ) : (
            // Phones: one button and a bottom sheet in thumb reach, with an
            // explicit way back to the results.
            <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
              <SheetTrigger asChild>{filtersTrigger}</SheetTrigger>
              <SheetContent side="bottom" className="max-h-[85svh] gap-0 overflow-y-auto rounded-t-2xl">
                <SheetHeader>
                  <SheetTitle>{t.filters}</SheetTitle>
                  <SheetDescription className="sr-only">{t.filtersDescription}</SheetDescription>
                </SheetHeader>
                <div className="grid gap-4 px-4">{filterControls}</div>
                <SheetFooter className="pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <Button type="button" size="lg" className="h-12" onClick={() => setFiltersOpen(false)}>
                    {t.showResults(visible.length)}
                  </Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          )}

          <div className="ml-auto flex items-center justify-end gap-4 max-sm:w-full">
            {anyActive && (
              <Button id="clear-filters" type="button" variant="ghost" className="t-soft h-10 max-sm:mr-auto" onClick={clearAll}>
                <XIcon aria-hidden="true" />
                {t.clear}
              </Button>
            )}
            <span
              id="result-count"
              aria-live="polite"
              className="min-w-24 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums"
            >
              {ready && (
                <span key={visible.length} className="t-soft inline-block">
                  {t.coffeeCount(visible.length)}
                </span>
              )}
            </span>
          </div>
        </div>
        {/* Applied filters stay visible and individually removable, so
            the toolbar always says *what* is filtered, not just how many. */}
        <ul
          aria-label={t.activeFilters}
          inert={!chips.some((chip) => chip.open)}
          className="-mx-1 my-0 flex list-none flex-wrap p-0"
        >
          {chips.map((chip) => (
            <li key={chip.key} className="t-chip-wrap" data-state={chip.open ? 'open' : 'closed'}>
              <div>
                <div className="t-chip px-1 pt-2 pb-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-9 pr-2 font-normal lg:h-7"
                    aria-label={t.removeFilter(chip.label)}
                    onClick={chip.remove}
                  >
                    {chip.label}
                    <XIcon aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>


      {visible.length === 0 ? (
        <Empty id="empty-state" className="t-reveal border border-solid bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchXIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{emptyTitle}</EmptyTitle>
            {!noData && <EmptyDescription>{t.emptyHint}</EmptyDescription>}
          </EmptyHeader>
          {!noData && (
            <EmptyContent>
              <Button type="button" variant="outline" onClick={clearAll}>
                <XIcon aria-hidden="true" />
                {t.clear}
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <Table
          id="coffee-table"
          containerId="table-wrap"
          containerClassName="border bg-card lg:overflow-x-clip"
          className="lg:min-w-[320px] lg:table-fixed"
        >
          <TableCaption className="sr-only">{t.tableCaption(sortColumnLabel, sort.dir === 'asc')}</TableCaption>
          {/* Fixed proportions on desktop, so columns don't jump as
              filtering changes which rows (and widths) are present. */}
          <colgroup>
            {['lg:w-[26%]', 'lg:w-[13%]', 'lg:w-[12%]', 'lg:w-[13%]', 'lg:w-[10%]', 'lg:w-[9%]', 'lg:w-[17%]'].map((w, i) => (
              <col key={i} className={w} />
            ))}
          </colgroup>
          <TableHeader className="bg-muted lg:sticky lg:top-[calc(var(--site-header-h,5rem)+var(--ct-toolbar-h,3.5rem))] lg:z-[1] short:static [&_tr]:border-b-0">
            <TableRow className="hover:bg-transparent">
              {columns.map((col) => {
                const useMobile = !isDesktop && col.mobileKey;
                const key = useMobile ? col.mobileKey! : col.key;
                const label = useMobile ? col.mobileLabel! : col.label;
                const active = sort.key === key;
                return (
                  <TableHead
                    key={col.key}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={cn('h-11 px-3 whitespace-normal lg:px-4 shadow-[inset_0_-1px_0_var(--border)]', col.numeric && 'text-right', col.className)}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      data-sort={key}
                      onClick={() => toggleSort(key)}
                      className={cn(
                        'h-auto min-h-11 shrink gap-1 rounded-sm p-0 text-left whitespace-normal hover:bg-transparent hover:text-foreground dark:hover:bg-transparent',
                        col.numeric && 'flex-row-reverse',
                        active ? 'font-bold text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {label}
                      <span aria-hidden="true" className="t-swap">
                        <ArrowUpDownIcon data-active={!active || undefined} className="size-3.5 data-[active]:opacity-40" />
                        <ArrowUpIcon
                          data-active={active || undefined}
                          className={cn('size-3.5', active && sort.dir === 'desc' && 'rotate-180')}
                        />
                      </span>
                    </Button>
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody ref={bodyRef}>
            {visible.map((r) => (
              <TableRow
                key={r.id}
                data-name={r.name}
                data-roaster={r.roaster}
                data-origin={r.origin}
                data-process={r.process}
                data-roast={r.roast}
                data-weight={r.weight ?? ''}
                data-price={r.price}
                data-per100g={r.per100g !== null && !r.priceUnclear ? r.per100g.toFixed(4) : ''}
                data-price-unclear={r.priceUnclear || undefined}
                data-best={r.best || undefined}
                className="data-[best]:bg-muted/60 data-[best]:hover:bg-muted"
              >
                <TableCell className="relative px-3 py-3 whitespace-normal lg:pr-10 lg:pl-4">
                  {/* One-click "this row is wrong" report (issue #85), prefilled
                      GitHub issue form. Quiet at rest: a correction
                      affordance, not a feature to advertise. */}
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-xs"
                    className="absolute top-2.5 right-2 text-muted-foreground opacity-40 hover:opacity-100 focus-visible:opacity-100 max-lg:hidden"
                  >
                    <a
                      href={r.reportHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={t.reportRowTitle(r.name)}
                      aria-label={t.reportRowTitle(r.name)}
                      // Out of the tab order: one per row would add ~440 tab
                      // stops. Screen readers still reach it; keyboard users
                      // have the footer's "Report a problem" link.
                      tabIndex={-1}
                    >
                      <FlagIcon aria-hidden="true" />
                    </a>
                  </Button>
                  <div className="flex items-start gap-3">
                    <CompareTick
                      id={r.id}
                      checked={compared.includes(r.id)}
                      disabled={compared.length >= COMPARE_MAX && !compared.includes(r.id)}
                      label={t.compareRow(r.name, [r.weight !== null && `${r.weight} g`, r.variant].filter(Boolean).join(', '))}
                      onToggle={toggleCompared}
                    />
                    <div className="min-w-0">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group/link rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        {nameHead(r.name)}
                        {/* The arrow stays glued to the last word, never alone
                            on its own line. */}
                        <span className="whitespace-nowrap">
                          {nameTail(r.name)}
                          <ArrowUpRightIcon
                            aria-hidden="true"
                            className="t-learn-arrow ml-1 inline size-3 align-baseline text-muted-foreground group-hover/link:text-foreground"
                          />
                        </span>
                        <span className="sr-only"> {t.opensNewTab}</span>
                      </a>
                      {/* Secondary line. Desktop: the roast type (unless the
                          page is locked to one), so capsules and drip bags never
                          pass for bags of beans. Mobile: also the roaster and
                          process, whose columns are hidden there. */}
                      {!roastLocked && r.roastLabel && (
                        <span className="mt-0.5 block text-xs text-muted-foreground max-lg:hidden">{r.roastLabel}</span>
                      )}
                      <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">
                        {[r.roaster, !roastLocked && r.roastLabel, r.processLabel, r.decaf && t.decaf]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {r.options.length > 1 && <PackOptions coffee={r} lang={lang} />}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="px-4 py-3 whitespace-normal max-lg:hidden">{r.roaster}</TableCell>
                <TableCell className="px-4 py-3 whitespace-normal text-muted-foreground max-[520px]:hidden">
                  {r.originLabel ?? '—'}
                  {r.blendComposition && <span className="ml-1 text-xs">({r.blendComposition})</span>}
                </TableCell>
                <TableCell className="px-3 py-3 max-lg:hidden lg:px-4">
                  {/* Decaf shows whether or not the process is known (#306). */}
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {r.process ? (
                      <Badge
                        variant={r.processVariant}
                        title={r.processLabel ?? undefined}
                        className="shrink whitespace-normal"
                      >
                        {r.processLabel}
                      </Badge>
                    ) : (
                      !r.decaf && <span className="text-muted-foreground">—</span>
                    )}
                    {r.decaf && (
                      <Badge variant="outline" title={t.decafTitle} className="ct-decaf-tag">
                        {t.decaf}
                      </Badge>
                    )}
                  </span>
                </TableCell>
                <TableCell className="px-4 py-3 text-right text-[0.8125rem] tabular-nums max-lg:hidden">
                  {r.weight !== null ? `${r.weight} g` : '—'}
                  {r.variant && (
                    <span className="ml-auto block max-w-40 text-xs whitespace-normal text-muted-foreground">
                      {r.variant}
                    </span>
                  )}
                </TableCell>
                <TableCell className="px-3 py-3 text-right tabular-nums lg:px-4">
                  <span className="text-[0.8125rem] text-muted-foreground max-lg:hidden">{eur(r.price)}</span>
                  {/* Mobile: the Weight and Per 100 g columns are hidden, so
                      this cell carries all three, value first. */}
                  <span className="flex flex-col items-end gap-0.5 lg:hidden">
                    {/* The unit wraps under the amount only on very narrow
                        screens (<400px), instead of widening the table. */}
                    <span
                      className={cn(
                        'flex items-center justify-end gap-x-1 text-base font-bold max-[399px]:flex-wrap',
                        r.priceUnclear ? 'text-muted-foreground' : 'text-foreground',
                      )}
                    >
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        {staleMarker(r)}
                        {fromLabel(r)}
                        {r.per100g !== null ? eur(r.per100g) : eur(r.price)}
                      </span>
                      {r.per100g !== null && <span className="whitespace-nowrap">/ 100 g</span>}
                    </span>
                    {r.per100g !== null && (
                      <span className="text-xs text-muted-foreground">
                        {eur(r.price)} · {r.weight} g
                      </span>
                    )}
                    {r.best && (
                      <Badge className="bg-foreground text-background" title={t.bestValueTitle}>
                        {t.bestValue}
                      </Badge>
                    )}
                    {r.priceUnclear && <PriceUnclearBadge label={t.priceUnclear} explanation={t.priceUnclearTitle} />}
                  </span>
                </TableCell>
                <TableCell className="px-4 py-3 text-right text-lg font-bold text-foreground tabular-nums max-lg:hidden">
                  {/* Badges go under the price: beside it, the Slovak labels
                      push the price out of the column. */}
                  <span className="flex flex-col items-end gap-1">
                    <span className="inline-flex items-center gap-2">
                      {staleMarker(r)}
                      {fromLabel(r)}
                      <span className={cn(r.priceUnclear && 'text-muted-foreground line-through decoration-muted-foreground/60')}>
                        {r.per100g !== null ? eur(r.per100g) : '—'}
                      </span>
                    </span>
                    {r.best && (
                      <Badge className="bg-foreground text-background" title={t.bestValueTitle}>
                        {t.bestValue}
                      </Badge>
                    )}
                    {r.priceUnclear && <PriceUnclearBadge label={t.priceUnclear} explanation={t.priceUnclearTitle} />}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {dataStale && rows.some(isRowStale) && (
        <p className="m-0 text-xs text-muted-foreground">
          <ClockAlertIcon aria-hidden="true" className="mr-1 inline size-3.5 align-text-bottom" />
          {t.staleAlertLegend}
        </p>
      )}

      <CompareTray
        lang={lang}
        coffees={compared.map((id) => (visible.find((c) => c.id === id) ?? allCoffees.find((c) => c.id === id))!)}
        onRemove={(id) => toggleCompared(id, false)}
        onClear={() => setCompared([])}
      />

      <p className="m-0 text-xs text-muted-foreground">
        {t.tipNudge}{' '}
        <TextLink href="https://ko-fi.com/slovakcoffeemap">{t.tipNudgeLink}</TextLink>
      </p>
    </div>
  );
}
