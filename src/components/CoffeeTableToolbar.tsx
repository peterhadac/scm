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

interface Props {
  lang: Lang;
  toolbarRef: React.Ref<HTMLDivElement>;
  searchRef: React.Ref<HTMLInputElement>;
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

// The sticky bar above the table: search, filters, the result count, and a
// chip for each applied filter.
export function CoffeeTableToolbar({
  lang,
  toolbarRef,
  searchRef,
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

  const filtersTrigger = (
    <Button id="filters-toggle" type="button" variant="secondary" className="h-10">
      <SlidersHorizontalIcon aria-hidden="true" />
      {t.filters}
      {activeFilterCount > 0 && <Badge variant="secondary" className="bg-card t-pop h-5 min-w-5 px-1.5 tabular-nums">{activeFilterCount}</Badge>}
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

  return (
    <div
      ref={toolbarRef}
      className="sticky top-[var(--site-header-h,5rem)] z-10 border-b bg-background py-2 short:static"
    >
      <div className="flex flex-wrap items-center gap-2 sm:gap-4 lg:gap-2">
        {/* One row, to keep the sticky toolbar short: the placeholder names
            the field, the label is for screen readers. */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <Label
            htmlFor="filter-search"
            className="sr-only"
          >
            {t.filterList}
          </Label>
          <div className="relative w-full sm:w-64 lg:w-44 xl:w-48">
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
              placeholder={t.filterList}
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
                // As wide as its text asks for. The pack size never gives way: cut to
                // "up to …" it would say nothing.
                className={cn('max-w-40 min-w-0 flex-auto px-2', f.key === 'size' && 'shrink-0')}
              />
            ))}
          </div>
        ) : (
          // Phones: one button and a bottom sheet in thumb reach, with an
          // explicit way back to the results.
          <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
            <SheetTrigger asChild>{filtersTrigger}</SheetTrigger>
            <SheetContent side="bottom" closeLabel={t.close} className="max-h-[85svh] gap-0 overflow-y-auto rounded-t-2xl">
              <SheetHeader>
                <SheetTitle>{t.filters}</SheetTitle>
                <SheetDescription className="sr-only">{t.filtersDescription}</SheetDescription>
              </SheetHeader>
              <div className="grid gap-4 px-4">{filterControls}</div>
              <SheetFooter className="pb-[max(1rem,env(safe-area-inset-bottom))]">
                <Button type="button" size="lg" className="h-12" onClick={() => setFiltersOpen(false)}>
                  {t.showResults(shown)}
                </Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        )}

        <div className="ml-auto flex items-center justify-end gap-4 max-sm:w-full lg:gap-2">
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
  );
}
