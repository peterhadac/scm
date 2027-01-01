import * as React from 'react';
import { ArrowUpDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, ClockAlertIcon, SearchXIcon, SquareCheckIcon, XIcon } from 'lucide-react';
import { cn } from 'cn';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CoffeeTableRow } from './CoffeeTableRow';
import { CoffeeTableToolbar, markedSize } from './CoffeeTableToolbar';
import { CompareTray, COMPARE_MAX } from './CompareTray';
import { PriceRuler } from './PriceRuler';
import { TextLink } from './TextLink';
import {
  NO_FILTERS,
  asksForAll,
  daysSince,
  groupByCoffee,
  isDataStale,
  isRowStale,
  matchingPacks,
  priceBins,
  rulerPrices,
  searchFromView,
  sizeOptions,
  uniqueOptions,
  unpackRows,
  viewFromSearch,
  visibleCoffees,
  type FilterKey,
  type SortKey,
  type UrlView,
} from '@/lib/coffeeTable';
import { UI, formatDate, formatDaysAgo, formatEur, isTasteSearch, type Lang } from '@/lib/i18n';
import { noResultEvent, track } from '@/lib/track';

interface Props {
  lang: Lang;
  title: string;
  // The country's shape on origin pages, as a path in a 120 x 120 box.
  outline: string | null;
  // PriceRuler's data, its lists as JSON.
  ruler: { prices: string; others: string; max: number };
  // Every pack, from packRows().
  packedRows: string;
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

// Coffees on one page. Everything at once is only for those who ask for it:
// 600+ rows keep a slow phone busy for seconds.
const ALL = Number.MAX_SAFE_INTEGER;
const PAGE_SIZES = [15, 30, 60, 100, ALL];

// On desktop; with a column hidden the others share its room.
const COLUMN_WIDTHS: Record<SortKey, string> = {
  name: 'lg:w-[25%]',
  roaster: 'lg:w-[13%]',
  origin: 'lg:w-[12%]',
  process: 'lg:w-[13%]',
  weight: 'lg:w-[10%]',
  price: 'lg:w-[9%]',
  per100g: 'lg:w-[14%]',
};
const NONE_HIDDEN: SortKey[] = [];

type PriceLimits = Pick<UrlView, 'floor' | 'limit'>;
const NO_LIMITS: PriceLimits = { floor: null, limit: null };

const topOf = (el: Element) => el.getBoundingClientRect().top;

export default function CoffeeTableIsland({ lang, title, outline, ruler, packedRows, roastLocked, roastOptions, summary }: Props) {
  const t = UI[lang];
  const rows = React.useMemo(() => unpackRows(packedRows, lang), [packedRows, lang]);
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
  // Like lastFilters below: the removed chip keeps its text while it leaves.
  const [lastQuery, setLastQuery] = React.useState('');
  const [filters, setFilters] = React.useState(NO_FILTERS);
  // This page's packs of the chosen sizes; none while no size is chosen.
  const sizedPacks = React.useMemo(() => rows.filter((r) => filters.size.includes(r.size)), [rows, filters.size]);
  const deferredFilters = React.useDeferredValue(filters);
  // Coffees ticked for comparison, in the order they were ticked.
  const [compared, setCompared] = React.useState<string[]>([]);
  const toggleCompared = React.useCallback(
    (id: string, on: boolean) =>
      setCompared((ids) => (on ? [...ids, id].slice(0, COMPARE_MAX) : ids.filter((x) => x !== id))),
    [],
  );
  const [sort, setSort] = React.useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'per100g', dir: 'asc' });
  const searchRef = React.useRef<HTMLInputElement>(null);
  const filtersRef = React.useRef<HTMLButtonElement>(null);
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const tableRef = React.useRef<HTMLTableElement>(null);
  const bodyRef = React.useRef<HTMLTableSectionElement>(null);
  // Row positions just before a sort, for the reorder glide below.
  const rowTops = React.useRef<Map<Element, number> | null>(null);
  // Last value of each filter: a removed chip keeps its label while it leaves.
  const [lastFilters, setLastFilters] = React.useState(filters);
  // Every coffee, or only the cheapest of each roaster.
  const [all, setAll] = React.useState(false);
  const deferredQuery = React.useDeferredValue(query);
  // The least and the most to pay per 100 g, set on the price ruler; null = no limit.
  const [prices, setPrices] = React.useState<PriceLimits>(NO_LIMITS);
  const deferredPrices = React.useDeferredValue(prices);
  const priced = prices.floor !== null || prices.limit !== null;
  // What the price is chosen from: the coffees that match everything else.
  const narrowed = deferredQuery.trim() !== '' || Object.values(deferredFilters).some((values) => values.length > 0);
  const rulerData = React.useMemo(() => {
    const packs = matchingPacks(rows, { query: deferredQuery, filters: deferredFilters });
    return {
      count: groupByCoffee(packs).length,
      prices: narrowed ? rulerPrices(packs, roastLocked) : (JSON.parse(ruler.prices) as number[]),
      // No bars of the whole catalogue behind a few coffees: theirs would be too low to see.
      others: narrowed ? priceBins([], ruler.max) : (JSON.parse(ruler.others) as number[]),
      max: ruler.max,
    };
  }, [rows, ruler, narrowed, deferredQuery, deferredFilters, roastLocked]);
  // Like lastFilters: the removed chip keeps its prices while it leaves.
  const [lastPrices, setLastPrices] = React.useState<PriceLimits>({ floor: null, limit: 0 });
  const [hiddenColumns, setHiddenColumns] = React.useState(NONE_HIDDEN);
  // Matches Tailwind's lg breakpoint, where the table gains its Roaster,
  // Process, Weight and Per 100 g columns. Content-driven: all seven
  // columns only fit from ~1024px; below that the wrapper would clip the
  // Per 100 g column.
  const isDesktop = useMediaQuery('(min-width: 1024px)', true);

  React.useEffect(() => {
    // The server can't see the query string, so filters from a link apply here.
    // Without one, setting even empty filters would redraw every row.
    if (window.location.search) {
      const view = viewFromSearch(window.location.search, rows);
      changeQuery(view.query);
      setFilters(roastLocked ? { ...view.filters, roast: [] } : view.filters);
      setLastFilters(view.filters);
      changePrices(view.floor, view.limit);
      setAll(view.all);
    }
    setNow(Date.now());
    setReady(true);
  }, [rows, roastLocked]);

  // Shows what CoffeeTable.astro hid, once the rows match the filters from the address:
  // the text and the prices reach them a moment later.
  const settled = ready && deferredQuery === query && deferredPrices === prices;
  React.useEffect(() => {
    if (settled) delete document.documentElement.dataset.filtering;
  }, [settled]);

  // The address follows the filters, so a filtered table can be shared. Not on
  // every step of a drag: Safari throws after 100 changes in 30 seconds.
  React.useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      const { pathname, search, hash } = window.location;
      const next = searchFromView({ query, filters, ...prices, all }, search);
      if (next !== search) window.history.replaceState(window.history.state, '', pathname + next + hash);
    }, 300);
    return () => clearTimeout(timer);
  }, [ready, query, filters, prices, all]);

  // Counts an event once per page view. Only for what the visitor does: never for a choice that came with the address.
  const counted = React.useRef(new Set<string>());
  const count = React.useCallback((event: string) => {
    if (counted.current.has(event)) return;
    counted.current.add(event);
    track(event);
  }, []);

  // Like the page view in Layout.astro: not before the page is seen, nor on one that is being replaced.
  React.useEffect(() => {
    const seen = () => {
      if (!window.scmLeaving && document.visibilityState === 'visible') count('list: seen');
    };
    document.addEventListener('visibilitychange', seen);
    seen();
    return () => document.removeEventListener('visibilitychange', seen);
  }, [count]);

  // Counts a text that no coffee here matches, whatever the filters, once the visitor stops typing.
  React.useEffect(() => {
    const event = noResultEvent(query);
    if (!event || !rows.length) return;
    const timer = setTimeout(() => {
      if (counted.current.has(event) || visibleCoffees(rows, { query, filters: NO_FILTERS, ...NO_LIMITS, all: true, sort: { key: 'name', dir: 'asc' } }, lang).length) return;
      count(event);
    }, 2000);
    return () => clearTimeout(timer);
  }, [query, rows, lang, count]);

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
      size: sizeOptions(rows, lang),
      roaster: uniqueOptions(rows, 'roaster', lang),
      origin: uniqueOptions(rows, 'origin', lang),
      process: uniqueOptions(rows, 'process', lang),
    }),
    [rows, lang],
  );

  // A ticked coffee stays in the comparison when the filters hide its row, at its
  // pack of the chosen size if it has one.
  const comparing = compared.length > 0;
  const allCoffees = React.useMemo(() => (comparing ? [...groupByCoffee(sizedPacks), ...groupByCoffee(rows)] : []), [rows, sizedPacks, comparing]);

  // A short page shows everything at once.
  const fitsOnePage = summary.coffees <= PAGE_SIZES[0];
  const visible = React.useMemo(
    () => visibleCoffees(rows, { query: deferredQuery, filters, ...deferredPrices, all: all || fitsOnePage, sort }, lang),
    [rows, deferredQuery, deferredPrices, filters, all, fitsOnePage, sort, lang],
  );
  const matching = visible.reduce((n, c) => n + 1 + c.more, 0);

  // The page starts at this coffee; a new list (sort, filter) starts over.
  const [pageSize, setPageSize] = React.useState(PAGE_SIZES[0]);
  const [page, setPage] = React.useState({ of: visible, start: 0 });
  const start = page.of === visible ? page.start : 0;
  const end = Math.min(start + pageSize, visible.length);

  // The buttons are below the table, so a new page starts back at its top.
  // Focus goes along: the pressed button may be disabled now.
  function turnTo(next: number) {
    setPage({ of: visible, start: next });
    tableRef.current?.focus({ preventScroll: true });
    tableRef.current?.scrollIntoView();
  }

  // Table sort reorder (transitions.dev): rows glide to their new place.
  // Long tables, and pages that get other coffees, cross-fade instead.
  React.useLayoutEffect(() => {
    const body = bodyRef.current;
    const before = rowTops.current;
    rowTops.current = null;
    if (!body || !before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rows = [...body.children];
    if (before.size > 50 || rows.some((row) => !before.has(row))) {
      body.animate({ opacity: [0, 1] }, { duration: 250, easing: 'ease-in-out' });
      return;
    }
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
  const anyActive = activeFilterCount > 0 || priced || query.trim() !== '';

  // Changes only with the filters, because every row gets it.
  const setFilter = React.useCallback((key: FilterKey, value: string[]) => {
    // A choice taken away is not a use of the filter. Only a size is named: the others could say too much.
    for (const added of value.filter((v) => !filters[key].includes(v))) count(key === 'size' ? `list: size ${added}` : `list: ${key}`);
    setFilters((f) => ({ ...f, [key]: value }));
    if (value.length) setLastFilters((f) => ({ ...f, [key]: value }));
  }, [filters, count]);

  // The pressed "+17" goes away, so focus moves to the top of the roaster's coffees.
  const showRoaster = React.useCallback((roaster: string) => {
    setFilter('roaster', [roaster]);
    tableRef.current?.focus({ preventScroll: true });
    // Not to the table, as in turnTo: on phones the toolbar is about to grow by a chip, over the first coffee.
    if (topOf(wrapRef.current!) < 0) wrapRef.current!.scrollIntoView();
  }, [setFilter]);

  function changeQuery(text: string) {
    setQuery(text);
    if (text.trim()) setLastQuery(text.trim());
  }

  function changePrices(floor: number | null, limit: number | null) {
    setPrices({ floor, limit });
    if (floor !== null || limit !== null) setLastPrices({ floor, limit });
  }

  function typeQuery(text: string) {
    if (text.trim()) count('list: text');
    changeQuery(text);
  }

  function dragPrices(floor: number | null, limit: number | null) {
    // As in setFilter: a limit taken away doesn't count.
    if ((floor !== null && floor !== prices.floor) || (limit !== null && limit !== prices.limit)) count('list: price');
    changePrices(floor, limit);
  }

  function clearAll() {
    setQuery('');
    setPrices(NO_LIMITS);
    setFilters(NO_FILTERS);
    // Phones have the text field in the closed sheet.
    (isDesktop ? searchRef : filtersRef).current?.focus();
  }

  function toggleSort(key: SortKey) {
    count(`list: sort ${key}`);
    rowTops.current = new Map([...(bodyRef.current?.children ?? [])].map((row) => [row, topOf(row)]));
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  }

  const filterFields: { key: FilterKey; label: string; opts: { value: string; label: string }[] }[] = [
    { key: 'size', label: t.pack, opts: options.size },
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

  // Phones fold these columns away themselves.
  const hidden = isDesktop ? hiddenColumns : NONE_HIDDEN;
  const shownColumns = columns.filter((c) => !hidden.includes(c.key));

  const noData = rows.length === 0;

  const dataAgeDays = summary.lastUpdated ? daysSince(summary.lastUpdated, now) : 0;
  const dataStale = isDataStale(summary.lastUpdated, now);

  const trimmedQuery = query.trim();
  // On desktop the text field and the filter buttons show their own value, so
  // only the price limit, set further up, needs a chip. On phones the pack sizes
  // above the table do too.
  const shownPrices = priced ? prices : lastPrices;
  const chips = [
    {
      key: 'limit',
      open: priced,
      label: t.priceRange(shownPrices.floor === null ? null : eur(shownPrices.floor), shownPrices.limit === null ? null : eur(shownPrices.limit)),
      remove: () => setPrices(NO_LIMITS),
    },
    ...(isDesktop
      ? []
      : [{ key: 'query', open: trimmedQuery !== '', label: t.quoted(trimmedQuery || lastQuery), remove: () => setQuery('') }]),
    ...(isDesktop ? [] : filterFields).map((f) => {
      const value = filters[f.key].length ? filters[f.key] : lastFilters[f.key];
      return {
        key: f.key,
        open: filters[f.key].length > 0 && !(f.key === 'size' && markedSize(filters.size)),
        label: `${f.label}: ${f.opts.filter((o) => value.includes(o.value)).map((o) => o.label).join(', ')}`,
        remove: () => setFilter(f.key, []),
      };
    }),
  ];
  const emptyTitle = noData
    ? t.emptyNoData
    : trimmedQuery && (activeFilterCount > 0 || priced)
      ? t.emptySearchAndFilters
      : trimmedQuery
        ? t.emptySearch(trimmedQuery)
        : t.emptyFiltered;
  const sortColumnLabel = columns.find((c) => c.key === sort.key)?.label ?? '';

  // Drawn once, for its ids: on desktop beside the title, on phones in the Filters sheet.
  const priceRuler = (
    <PriceRuler
      lang={lang}
      {...rulerData}
      {...prices}
      within={matching}
      onChange={dragPrices}
    />
  );

  return (
    <div ref={wrapRef} className="flex scroll-mt-[calc(var(--site-header-h,5rem)+0.5rem)] flex-col gap-3">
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
        {/* The server draws the desktop version, so the CSS hides it on phones. */}
        {isDesktop && <div className="max-lg:hidden">{priceRuler}</div>}
      </div>

      {/* Each "·" belongs to the item after it, so a wrapped line never
          ends on a dangling separator. */}
      <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs lg:text-[0.8125rem]/4 text-muted-foreground">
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
            <span aria-hidden="true" className="size-2 rounded-full bg-trail-green" />
            <time dateTime={summary.lastUpdated} title={formatDate(summary.lastUpdated, lang)}>
              {t.updatedAgo(formatDaysAgo(dataAgeDays, lang))}
            </time>
          </span>
        )}
      </p>

      {dataStale && (
        <Alert className="border-destructive py-2 [&>svg]:text-destructive">
          <ClockAlertIcon aria-hidden="true" />
          <AlertDescription className="text-foreground">
            <p className="m-0">{t.staleAlertBody(formatDaysAgo(dataAgeDays, lang))}</p>
          </AlertDescription>
        </Alert>
      )}

      <CoffeeTableToolbar
        lang={lang}
        toolbarRef={toolbarRef}
        searchRef={searchRef}
        filtersRef={filtersRef}
        priceRuler={priceRuler}
        query={query}
        setQuery={typeQuery}
        filterFields={filterFields}
        filters={filters}
        setFilter={setFilter}
        activeFilterCount={activeFilterCount}
        chips={chips}
        anyActive={anyActive}
        clearAll={clearAll}
        isDesktop={isDesktop}
        ready={ready}
        columns={columns.filter((c) => c.key !== 'name')}
        hidden={hiddenColumns}
        toggleColumn={(key) => {
          if (!hiddenColumns.includes(key as SortKey)) count('list: columns');
          setHiddenColumns((h) => (h.includes(key as SortKey) ? h.filter((k) => k !== key) : [...h, key as SortKey]));
        }}
        shown={matching}
      />

      {/* Shown by CoffeeTable.astro while it hides the table. Takes no room: no height,
          and the margin undoes the gap. Gone as the filters apply, or the growing toolbar would move it. */}
      {!ready && (
        <div id="table-loading" className="-mb-3 hidden h-0">
          <p role="status" className="m-0 flex h-11 w-full shrink-0 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Spinner aria-hidden="true" />
            {t.loadingCoffees}
          </p>
        </div>
      )}

      {!fitsOnePage && visible.length > 0 && !asksForAll({ query: deferredQuery, filters }) && (
        <p id="list-view" className="-my-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground lg:text-[0.8125rem]/4">
          <span aria-live="polite">{all ? t.allCoffees : t.onePerRoaster}</span>
          <span aria-hidden="true">·</span>
          <Button
            type="button"
            variant="link"
            // Pressed larger than its line, which keeps its height.
            className="relative h-auto rounded-sm p-0 text-[length:inherit] after:absolute after:-inset-3.5"
            onClick={() => {
              if (!all) count('list: show all');
              setAll(!all);
            }}
          >
            {all ? t.showOnePerRoaster : t.showAll}
          </Button>
        </p>
      )}

      {/* Where the line above stands without a text, so that the field doesn't move while one types. */}
      {isTasteSearch(deferredQuery) && (
        <p id="taste-search-hint" className="-my-1 text-xs text-muted-foreground lg:text-[0.8125rem]/4">
          {t.tasteHint}{' '}
          <TextLink variant="muted" href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}${lang === 'sk' ? '/sk' : ''}/ai-coffee/`}>
            {t.tasteHintLink}
          </TextLink>
        </p>
      )}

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
              <Button type="button" variant="secondary" onClick={clearAll}>
                <XIcon aria-hidden="true" />
                {t.clear}
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <Table
          ref={tableRef}
          id="coffee-table"
          data-place="table"
          tabIndex={-1}
          aria-rowcount={visible.length + 1}
          containerId="table-wrap"
          containerClassName="rounded-lg border bg-card lg:overflow-x-clip"
          className="scroll-mt-[var(--ct-toolbar-h,3.5rem)] outline-none lg:min-w-[320px] lg:table-fixed short:scroll-mt-0"
        >
          <TableCaption className="sr-only">{t.tableCaption(sortColumnLabel, sort.dir === 'asc')}</TableCaption>
          {/* Fixed proportions on desktop, so columns don't jump as
              filtering changes which rows (and widths) are present. */}
          <colgroup>
            {shownColumns.map((c) => (
              <col key={c.key} className={COLUMN_WIDTHS[c.key]} />
            ))}
            <col className="max-lg:hidden lg:w-[4%]" />
          </colgroup>
          <TableHeader className="bg-card lg:sticky lg:top-[calc(var(--site-header-h,5rem)+var(--ct-toolbar-h,3.5rem))] lg:z-[1] short:static [&_tr]:border-b-0">
            <TableRow aria-rowindex={1} className="hover:bg-transparent">
              {shownColumns.map((col) => {
                const useMobile = !isDesktop && col.mobileKey;
                const key = useMobile ? col.mobileKey! : col.key;
                const label = useMobile ? col.mobileLabel! : col.label;
                const active = sort.key === key;
                return (
                  <TableHead
                    key={col.key}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={cn('h-11 px-3 whitespace-normal lg:px-4 shadow-[inset_0_-1px_0_var(--border)]', col.key === 'name' && 'max-sm:pr-1', col.numeric && 'text-right', col.className)}
                  >
                    <div className={cn('flex items-center gap-2 lg:gap-3', col.numeric && 'justify-end')}>
                      <Button
                        type="button"
                        variant="ghost"
                        data-sort={key}
                        onClick={() => toggleSort(key)}
                        className={cn(
                          'h-auto min-h-11 shrink gap-1 rounded-sm p-0 text-left whitespace-normal hover:bg-transparent hover:text-foreground dark:hover:bg-transparent',
                          col.numeric ? 'flex-row-reverse' : 'max-lg:shrink-0',
                          active ? 'font-bold text-foreground' : 'text-foreground',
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
                      {/* Hidden from screen readers: every checkbox has its own name. */}
                      {col.key === 'name' && (
                        <span aria-hidden="true" className="flex items-center gap-1 text-[0.8125rem]/4 font-normal text-muted-foreground">
                          <SquareCheckIcon className="size-3.5 shrink-0 max-sm:hidden" />
                          {t.compareCue}
                        </span>
                      )}
                    </div>
                  </TableHead>
                );
              })}
              <TableHead className="shadow-[inset_0_-1px_0_var(--border)] max-lg:hidden">
                <span className="sr-only">{t.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          {/* Tabbing back, a control stops below the sticky toolbar and column headers. */}
          <TableBody ref={bodyRef} className="[&_[data-slot=badge]]:text-[0.8125rem] [&_:is(a,button)]:scroll-mt-[calc(var(--ct-toolbar-h,3.5rem)+3rem)]">
            {visible.slice(start, end).map((r, i) => (
              <CoffeeTableRow
                key={r.id}
                coffee={r}
                rowIndex={start + i + 2}
                lang={lang}
                roastLocked={roastLocked}
                stale={isRowStale(r, summary.lastUpdated, now)}
                ticked={compared.includes(r.id)}
                tickDisabled={compared.length >= COMPARE_MAX && !compared.includes(r.id)}
                onToggle={toggleCompared}
                hidden={hidden}
                onFilter={setFilter}
                onMore={showRoaster}
              />
            ))}
          </TableBody>
        </Table>
      )}

      {visible.length > PAGE_SIZES[0] && (
        <nav aria-label={t.pages} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="page-size" className="font-normal text-muted-foreground">
              {t.perPage}
            </Label>
            <NativeSelect
              id="page-size"
              value={pageSize}
              onChange={(e) => {
                const size = Number(e.target.value);
                count(`list: per page ${size === ALL ? 'all' : size}`);
                setPageSize(size);
                // The coffee at the top stays on the page.
                setPage({ of: visible, start: Math.floor(start / size) * size });
                // A shorter table would leave the visitor in the footer.
                if (size < pageSize) tableRef.current?.scrollIntoView();
              }}
              className="h-11 bg-card text-base lg:text-sm"
            >
              {PAGE_SIZES.map((size) => (
                <NativeSelectOption key={size} value={size}>
                  {size === ALL ? t.all : size}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span id="page-range" aria-live="polite" className="mr-2 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
              {t.pageRange(start + 1, end, visible.length)}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                id="previous-page"
                className="size-11"
                aria-label={t.previousPage}
                disabled={start === 0}
                onClick={() => turnTo(Math.max(0, start - pageSize))}
              >
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                id="next-page"
                className="size-11"
                aria-label={t.nextPage}
                disabled={end === visible.length}
                onClick={() => turnTo(end)}
              >
                <ChevronRightIcon aria-hidden="true" />
              </Button>
            </div>
          </div>
        </nav>
      )}

      {dataStale && rows.some((r) => isRowStale(r, summary.lastUpdated, now)) && (
        <p className="m-0 text-[0.8125rem] text-muted-foreground">
          <ClockAlertIcon aria-hidden="true" className="mr-1 inline size-3.5 align-text-bottom" />
          {t.staleAlertLegend}
        </p>
      )}

      <CompareTray
        lang={lang}
        coffees={compared.map((id) => (visible.find((c) => c.id === id) ?? allCoffees.find((c) => c.id === id))!)}
        onRemove={(id) => toggleCompared(id, false)}
        onClear={() => setCompared([])}
        onOpen={() => count('list: compare')}
      />
    </div>
  );
}
