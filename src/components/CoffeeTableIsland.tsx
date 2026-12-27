import * as React from 'react';
import { ArrowUpDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, ClockAlertIcon, SearchXIcon, XIcon } from 'lucide-react';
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
import { Table, TableBody, TableCaption, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CoffeeTableRow } from './CoffeeTableRow';
import { CoffeeTableToolbar } from './CoffeeTableToolbar';
import { CompareTray, COMPARE_MAX } from './CompareTray';
import { PriceRuler } from './PriceRuler';
import {
  NO_FILTERS,
  daysSince,
  groupByCoffee,
  isDataStale,
  isRowStale,
  searchFromView,
  uniqueOptions,
  unpackRows,
  viewFromSearch,
  visibleCoffees,
  type FilterKey,
  type SortKey,
} from '@/lib/coffeeTable';
import { UI, formatDate, formatDaysAgo, formatEur, type Lang } from '@/lib/i18n';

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

const topOf = (el: Element) => el.getBoundingClientRect().top;

export default function CoffeeTableIsland({ lang, title, outline, ruler, packedRows, roastLocked, roastOptions, summary }: Props) {
  const t = UI[lang];
  const rows = React.useMemo(() => unpackRows(packedRows, lang), [packedRows, lang]);
  const rulerData = React.useMemo(
    () => ({ prices: JSON.parse(ruler.prices) as number[], others: JSON.parse(ruler.others) as number[], max: ruler.max }),
    [ruler],
  );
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
  const tableRef = React.useRef<HTMLTableElement>(null);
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

  React.useEffect(() => {
    // The server can't see the query string, so filters from a link apply here.
    // Without one, setting even empty filters would redraw every row.
    if (window.location.search) {
      const view = viewFromSearch(window.location.search, rows);
      setQuery(view.query);
      setFilters(roastLocked ? { ...view.filters, roast: [] } : view.filters);
      setLastFilters(view.filters);
      changeLimit(view.limit);
    }
    setNow(Date.now());
    setReady(true);
  }, [rows, roastLocked]);

  // The address follows the filters, so a filtered table can be shared. Not on
  // every step of a drag: Safari throws after 100 changes in 30 seconds.
  React.useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      const { pathname, search, hash } = window.location;
      const next = searchFromView({ query, filters, limit }, search);
      if (next !== search) window.history.replaceState(window.history.state, '', pathname + next + hash);
    }, 300);
    return () => clearTimeout(timer);
  }, [ready, query, filters, limit]);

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
  const comparing = compared.length > 0;
  const allCoffees = React.useMemo(() => (comparing ? groupByCoffee(rows) : []), [rows, comparing]);

  const visible = React.useMemo(
    () => visibleCoffees(rows, { query: deferredQuery, filters, limit: deferredLimit, sort }, lang),
    [rows, deferredQuery, deferredLimit, filters, sort, lang],
  );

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

  const dataAgeDays = summary.lastUpdated ? daysSince(summary.lastUpdated, now) : 0;
  const dataStale = isDataStale(summary.lastUpdated, now);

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
        <PriceRuler lang={lang} {...rulerData} limit={limit} onLimitChange={changeLimit} />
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
        query={query}
        setQuery={setQuery}
        filterFields={filterFields}
        filters={filters}
        setFilter={setFilter}
        activeFilterCount={activeFilterCount}
        chips={chips}
        anyActive={anyActive}
        clearAll={clearAll}
        isDesktop={isDesktop}
        ready={ready}
        shown={visible.length}
      />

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
          ref={tableRef}
          id="coffee-table"
          tabIndex={-1}
          aria-rowcount={visible.length + 1}
          containerId="table-wrap"
          containerClassName="border bg-card lg:overflow-x-clip"
          className="scroll-mt-[var(--ct-toolbar-h,3.5rem)] outline-none lg:min-w-[320px] lg:table-fixed short:scroll-mt-0"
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
            <TableRow aria-rowindex={1} className="hover:bg-transparent">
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
          {/* Tabbing back, a control stops below the sticky toolbar and column headers. */}
          <TableBody ref={bodyRef} className="[&_:is(a,button)]:scroll-mt-[calc(var(--ct-toolbar-h,3.5rem)+3rem)]">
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
                variant="outline"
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
                variant="outline"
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
    </div>
  );
}
