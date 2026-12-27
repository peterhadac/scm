import * as React from 'react';
import { ArrowUpRightIcon, ClockAlertIcon, FlagIcon } from 'lucide-react';
import { cn } from 'cn';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TextLink } from './TextLink';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { roasterCoffeesHref } from '@/lib/roasterHref';
import { trustedPer100g, type CoffeeGroup } from '@/lib/coffeeTable';
import { UI, formatDate, formatEur, type Lang } from '@/lib/i18n';

const nameHead = (name: string) => {
  const i = name.trimEnd().lastIndexOf(' ');
  return i === -1 ? '' : name.slice(0, i + 1);
};
const nameTail = (name: string) => {
  const i = name.trimEnd().lastIndexOf(' ');
  return i === -1 ? name : name.slice(i + 1);
};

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

interface Props {
  coffee: CoffeeGroup;
  // Its place in the whole table, header included: not every row is drawn.
  rowIndex: number;
  lang: Lang;
  // On the roast-type pages the roast isn't repeated in every row.
  roastLocked: boolean;
  // Its price was last confirmed too long ago.
  stale: boolean;
  ticked: boolean;
  tickDisabled: boolean;
  onToggle: (id: string, on: boolean) => void;
}

// One coffee: all seven columns on desktop, folded into two or three below lg.
// Memoized, so showing more rows doesn't redraw the ones already there.
export const CoffeeTableRow = React.memo(function CoffeeTableRow({ coffee: r, rowIndex, lang, roastLocked, stale, ticked, tickDisabled, onToggle }: Props) {
  const t = UI[lang];
  const eur = (n: number) => formatEur(n, lang);
  const roaster = <TextLink variant="quiet" href={roasterCoffeesHref(r.roaster, lang)}>{r.roaster}</TextLink>;
  const staleMarker = stale ? (
    <StaleMarker title={t.staleTitle(formatDate(r.lastSeen, lang))} label={t.staleAriaLabel(formatDate(r.lastSeen, lang))} />
  ) : null;
  // "from" only where another pack really costs more per 100 g.
  const fromLabel = r.options.some((o) => !o.priceUnclear && o.per100g !== null && o.per100g > trustedPer100g(r)) ? (
    <span className="text-xs font-normal text-muted-foreground">{t.from}</span>
  ) : null;

  return (
    <TableRow
      aria-rowindex={rowIndex}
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
            href={`https://github.com/peterhadac/scm/issues/new?template=wrong-data.yml&title=${encodeURIComponent(`Wrong data: ${r.name}`)}&product-url=${encodeURIComponent(r.url)}`}
            target="_blank"
            rel="noopener noreferrer"
            title={t.reportRowTitle(r.name)}
            aria-label={t.reportRowTitle(r.name)}
            // Out of the tab order: one per row would add ~440 tab
            // stops. Screen readers still reach it; keyboard users
            // have the footer's "Report wrong data" link.
            tabIndex={-1}
          >
            <FlagIcon aria-hidden="true" />
          </a>
        </Button>
        <div className="flex items-start gap-3">
          <CompareTick
            id={r.id}
            checked={ticked}
            disabled={tickDisabled}
            label={t.compareRow(r.name, [r.weight !== null && `${r.weight} g`, r.variant].filter(Boolean).join(', '))}
            onToggle={onToggle}
          />
          <div className="min-w-0">
            <a
              href={r.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group/link rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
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
              {roaster}
              {[!roastLocked && r.roastLabel, r.processLabel, r.decaf && t.decaf]
                .filter(Boolean)
                .map((part) => ` · ${part}`)}
            </span>
            {r.stockLabel && (
              <Badge variant="outline" className="mt-1.5 flex">
                {r.stockLabel}
              </Badge>
            )}
            {r.options.length > 1 && <PackOptions coffee={r} lang={lang} />}
          </div>
        </div>
      </TableCell>
      <TableCell className="px-4 py-3 whitespace-normal max-lg:hidden">{roaster}</TableCell>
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
              {staleMarker}
              {fromLabel}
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
            {staleMarker}
            {fromLabel}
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
  );
});
