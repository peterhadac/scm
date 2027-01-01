import * as React from 'react';
import { XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ComparisonTable, type ComparisonAttribute } from '@/components/ui/comparison-table';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Sparkline } from '@/components/ui/sparkline';
import { UI, formatDate, formatEur, type Lang } from '@/lib/i18n';
import type { TableRowData } from '@/lib/coffeeTable';
import { TextLink } from './TextLink';

// More than three columns no longer read side by side.
export const COMPARE_MAX = 3;

interface Props {
  lang: Lang;
  coffees: TableRowData[];
  onRemove: (id: string) => void;
  onClear: () => void;
  // The visitor opened the comparison, which takes two coffees or more.
  onOpen: () => void;
}

// The coffees ticked in the table: a bar that stays in reach while scrolling,
// and a sheet that sets them side by side.
export function CompareTray({ lang, coffees, onRemove, onClear, onOpen }: Props) {
  const t = UI[lang];
  const eur = (n: number) => formatEur(n, lang);
  const [open, setOpen] = React.useState(false);
  if (coffees.length === 0) return null;

  const attributes: ComparisonAttribute<TableRowData>[] = [
    {
      key: 'per100g',
      label: t.per100g,
      lowest: (r) => (r.priceUnclear ? null : r.per100g),
      render: (r) => (
        <span className="font-display text-3xl leading-none font-bold">
          {r.priceUnclear ? (
            <Badge variant="outline" className="border-destructive/40 font-sans font-normal text-destructive">{t.priceUnclear}</Badge>
          ) : r.per100g !== null ? eur(r.per100g) : '—'}
        </span>
      ),
    },
    {
      key: 'price',
      label: t.price,
      render: (r) => [eur(r.price), r.weight !== null && `${r.weight} g`, r.variant].filter(Boolean).join(' · '),
    },
    {
      key: 'history',
      label: t.priceHistory,
      render: ({ since, moved, price }) =>
        since === null ? '—' : moved ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Sparkline points={moved.points} />
            {t.priceMoved(eur(moved.first), eur(price), formatDate(since, lang))}
          </span>
        ) : (
          t.priceSame(formatDate(since, lang))
        ),
    },
    {
      key: 'origin',
      label: t.origin,
      render: (r) => (r.originLabel ?? '—') + (r.blendComposition ? ` (${r.blendComposition})` : ''),
    },
    {
      key: 'process',
      label: t.process,
      render: (r) => (r.process ? <Badge variant={r.processVariant}>{r.processLabel}</Badge> : '—'),
    },
    { key: 'roast', label: t.roast, render: (r) => [r.roastLabel, r.decaf && t.decaf].filter(Boolean).join(' · ') || '—' },
  ];

  return (
    <div
      role="region"
      aria-label={t.compare}
      className="t-reveal sticky bottom-4 z-20 flex max-w-full items-center gap-2 self-center rounded-lg border border-foreground bg-card p-2 pl-4 shadow-lg"
    >
      <p role="status" className="m-0 text-sm">
        {coffees.length === 1 ? t.compareOneMore : t.compareChosen(coffees.length, COMPARE_MAX)}
      </p>
      <Sheet open={open} onOpenChange={(next) => {
        setOpen(next);
        if (next) onOpen();
      }}>
        <SheetTrigger asChild>
          <Button type="button" className="h-10" disabled={coffees.length < 2}>
            {t.compare}
          </Button>
        </SheetTrigger>
        <SheetContent data-place="compare" side="bottom" closeLabel={t.close} className="max-h-[90svh] gap-0 overflow-y-auto rounded-t-2xl">
          <div className="mx-auto w-full max-w-6xl pb-6">
            <SheetHeader>
              <SheetTitle className="text-3xl">{t.compareTitle}</SheetTitle>
              <SheetDescription className="sr-only">{t.compareDescription}</SheetDescription>
            </SheetHeader>
            <div className="px-4">
              <ComparisonTable
                caption={t.compareTitle}
                attributeLabel={t.compareAttribute}
                lowestLabel={t.lowest}
                options={coffees}
                attributes={attributes}
                renderHead={(r) => (
                  <span className="flex items-start justify-between gap-2">
                    <span>
                      <TextLink href={r.url} className="font-bold">
                        {r.name}
                        <span className="sr-only"> {t.opensNewTab}</span>
                      </TextLink>
                      <span className="block font-normal text-muted-foreground">{r.roaster}</span>
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t.compareRemove(r.name)}
                      onClick={() => onRemove(r.id)}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </span>
                )}
              />
            </div>
          </div>
        </SheetContent>
      </Sheet>
      <Button type="button" variant="ghost" size="icon" aria-label={t.compareClear} onClick={onClear}>
        <XIcon aria-hidden="true" />
      </Button>
    </div>
  );
}
