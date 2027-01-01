import { cn } from 'cn';
import * as React from 'react';
import { Columns3Icon, ListFilterIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { MultiSelect } from './MultiSelect';
import type { FilterKey, Filters } from '@/lib/coffeeTable';
import { UI, type Lang } from '@/lib/i18n';

const ANY_SIZE = 'any';
// Short enough for one row on a phone; screen readers get the full PACK_SIZE_LABELS.
const SHORT_SIZES: Record<string, string> = { '250': '250 g', '500': '500 g', '1000': '1 kg' };

// The pack size the phones' buttons mark; '' for a choice they can't show: over 1 kg, or two sizes.
export const markedSize = (chosen: string[]) =>
  chosen.length === 0 ? ANY_SIZE : chosen.length === 1 && chosen[0] in SHORT_SIZES ? chosen[0] : '';

interface Props {
  lang: Lang;
  toolbarRef: React.Ref<HTMLDivElement>;
  searchRef: React.Ref<HTMLInputElement>;
  filtersRef: React.Ref<HTMLButtonElement>;
  // Shown in the phones' Filters sheet.
  priceRuler: React.ReactNode;
  query: string;
  setQuery: (query: string) => void;
  filterFields: { key: FilterKey; label: string; opts: { value: string; label: string }[] }[];
  filters: Filters;
  setFilter: (key: FilterKey, value: string[]) => void;
  activeFilterCount: number;
  // Applied filters. A removed one stays in the list, closed, while it leaves.
  chips: { key: string; open: boolean; label: string; remove: () => void }[];
  // Anything to clear: a search, a filter or the price limit.
  anyActive: boolean;
  clearAll: () => void;
  isDesktop: boolean;
  // False in the server HTML, where the result count stays empty.
  ready: boolean;
  // The columns a visitor can hide, on desktop.
  columns: { key: string; label: string }[];
  hidden: string[];
  toggleColumn: (key: string) => void;
  // How many coffees the table shows.
  shown: number;
}

// The sticky bar above the table: search and filters (on phones the pack sizes and
// a sheet with everything), the result count, and a chip for each applied filter.
export function CoffeeTableToolbar({
  lang,
  toolbarRef,
  searchRef,
  filtersRef,
  priceRuler,
  query,
  setQuery,
  filterFields,
  filters,
  setFilter,
  activeFilterCount,
  chips,
  anyActive,
  clearAll,
  isDesktop,
  ready,
  columns,
  hidden,
  toggleColumn,
  shown,
}: Props) {
  const t = UI[lang];
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  const searchInput = (
    <div className="relative w-full lg:w-44 xl:w-48">
      <ListFilterIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={searchRef}
        id="filter-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={isDesktop ? t.findInList : undefined}
        autoComplete="off"
        aria-describedby="result-count taste-search-hint"
        className="h-11 bg-card pl-9 text-base lg:h-10 lg:text-sm [&::-webkit-search-cancel-button]:appearance-none"
      />
    </div>
  );

  // Phones: the usual pack sizes at hand, those this page has.
  const sizes = filterFields.find((f) => f.key === 'size')!;
  const packSizes = (
    <RadioGroup
      aria-label={sizes.label}
      value={markedSize(filters.size)}
      onValueChange={(value) => setFilter('size', value === ANY_SIZE ? [] : [value])}
      className="flex min-w-0 flex-1 flex-wrap gap-1.5 sm:flex-none"
    >
      {[{ value: ANY_SIZE, label: t.anySize }, ...sizes.opts.filter((o) => o.value in SHORT_SIZES)].map((o) => (
        <RadioGroupItem
          key={o.value}
          value={o.value}
          aria-label={o.label}
          className="min-h-11 min-w-11 flex-auto px-1.5 text-sm font-medium whitespace-nowrap sm:px-3"
        >
          {SHORT_SIZES[o.value] ?? o.label}
        </RadioGroupItem>
      ))}
    </RadioGroup>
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

  return (
    <div
      ref={toolbarRef}
      className="sticky top-[var(--site-header-h,5rem)] z-10 border-b bg-background py-2 short:static"
    >
      <div className="flex flex-wrap items-center gap-2 sm:gap-4 lg:gap-2">
        {/* One row, to keep the sticky toolbar short: the placeholder names
            the field, the label is for screen readers. */}
        {isDesktop && (
          <div className="flex min-w-0 items-center max-lg:hidden">
            <Label htmlFor="filter-search" className="sr-only">
              {t.findInList}
            </Label>
            {searchInput}
          </div>
        )}

        {/* One button per filter, naming what it filters until something is
            chosen. The CSS hides them on phones before hydration does. */}
        {isDesktop && (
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
                // As wide as its text asks for. The pack size never gives way: cut to
                // "up to …" it would say nothing.
                className={cn('max-w-40 min-w-0 flex-auto px-2', f.key === 'size' && 'shrink-0')}
              />
            ))}
          </div>
        )}

        {/* Phones: the pack sizes, and one button for a bottom sheet in thumb reach,
            with an explicit way back to the results. In the server HTML too, so
            nothing jumps. */}
        <div className="flex min-w-0 flex-1 items-start gap-2 sm:flex-none lg:hidden">
          {packSizes}
          <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
            <SheetTrigger asChild>
              <Button ref={filtersRef} id="filters-toggle" type="button" variant="secondary" className="relative size-11 p-0">
                <SlidersHorizontalIcon aria-hidden="true" />
                <span className="sr-only">{t.filters}</span>
                {activeFilterCount > 0 && <Badge className="absolute -top-1.5 -right-1.5 bg-foreground text-background t-pop h-5 min-w-5 px-1.5 tabular-nums">{activeFilterCount}</Badge>}
              </Button>
            </SheetTrigger>
            {/* Gone at once on desktop: while it closed, its ids would exist twice. */}
            {!isDesktop && (
              <SheetContent
                side="bottom"
                closeLabel={t.close}
                // Not into the text field: the keyboard would cover the sheet.
                onOpenAutoFocus={(e) => {
                  e.preventDefault();
                  (e.currentTarget as HTMLElement).focus();
                }}
                className="max-h-[85svh] scroll-pb-28 gap-0 overflow-y-auto rounded-t-2xl outline-none"
              >
                <SheetHeader>
                  <SheetTitle>{t.filters}</SheetTitle>
                  <SheetDescription className="sr-only">{t.filtersDescription}</SheetDescription>
                </SheetHeader>
                <div className="grid gap-4 px-4">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="filter-search" className="text-sm font-medium text-muted-foreground">
                      {t.findInList}
                    </Label>
                    {searchInput}
                  </div>
                  {filterControls}
                  {priceRuler}
                </div>
                {/* Always in view. The sheet's scroll-pb keeps a focused field above it. */}
                <SheetFooter className="sticky bottom-0 z-10 mt-4 border-t bg-background pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <Button type="button" size="lg" className="h-12" onClick={() => setFiltersOpen(false)}>
                    {t.showResults(shown)}
                  </Button>
                </SheetFooter>
              </SheetContent>
            )}
          </Sheet>
        </div>

        <div className={cn('ml-auto flex items-center justify-end gap-4 max-sm:w-full lg:gap-2', !anyActive && 'max-lg:contents')}>
          {anyActive && (
            <Button id="clear-filters" type="button" variant="ghost" className="t-soft h-10 max-sm:mr-auto" onClick={clearAll}>
              <XIcon aria-hidden="true" />
              {/* Narrow desktops need the room for the filters. */}
              <span className="lg:max-xl:sr-only">{t.clear}</span>
            </Button>
          )}
          <span
            id="result-count"
            aria-live="polite"
            // Unfiltered, the line below the title already shows this number.
            className={cn('min-w-24 lg:min-w-20 text-right text-[0.8125rem] whitespace-nowrap text-muted-foreground tabular-nums', !anyActive && 'sr-only')}
          >
            {ready && (
              <span key={shown} className="t-soft inline-block">
                {t.coffeeCount(shown)}
              </span>
            )}
          </span>
          {isDesktop && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="secondary" className="h-10 max-lg:hidden">
                  <Columns3Icon aria-hidden="true" />
                  {/* Narrow desktops need the room for the filters. */}
                  <span className="max-xl:sr-only">{t.columns}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {columns.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.key}
                    checked={!hidden.includes(c.key)}
                    onCheckedChange={() => toggleColumn(c.key)}
                    // Stays open, for hiding more than one.
                    onSelect={(e) => e.preventDefault()}
                  >
                    {c.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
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
          <li key={chip.key} className="t-chip-wrap max-w-full" data-state={chip.open ? 'open' : 'closed'}>
            <div>
              <div className="t-chip px-1 pt-2 pb-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-9 max-w-full pr-2 font-normal lg:h-7"
                  aria-label={t.removeFilter(chip.label)}
                  onClick={chip.remove}
                >
                  <span className="truncate">{chip.label}</span>
                  <XIcon aria-hidden="true" />
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
