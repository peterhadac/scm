import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { safeUrl } from '@/lib/coffees';
import { formatEur, type Lang } from '@/lib/i18n';

export interface DigestTableRow {
  row: { name: string; url: string; roaster: string; weight_g: number; variant?: string; price: number };
  prevPrice: number | null;
}

interface Props {
  rows: DigestTableRow[];
  lang: Lang;
  labels: { coffee: string; roaster: string; weight: string; price: string; before: string; change: string };
}

// The change as a step, like one on the homepage ridge: it starts at the old
// price and its height is the size of the change, capped at 30%.
function PriceStep({ from, to }: { from: number; to: number }) {
  const change = (to - from) / from;
  const y = 20 - (Math.max(-0.3, Math.min(0.3, change)) / 0.3) * 17;
  return (
    <span className="inline-flex items-center gap-3">
      <svg viewBox="0 0 80 40" aria-hidden="true" className="h-10 w-20">
        <path d={`M0 20H40V${y}H80`} fill="none" strokeWidth="4" className={change < 0 ? 'stroke-trail-green' : 'stroke-trail-red'} />
      </svg>
      <span className="w-14 text-right">
        {change > 0 ? '+' : '−'}
        {Math.max(1, Math.round(Math.abs(change) * 100))} %
      </span>
    </span>
  );
}

// One table shape for the digest's price drops, price rises and new
// arrivals. New arrivals have no previous price, so that column drops out.
export default function DigestTable({ rows, lang, labels }: Props) {
  const fmtEur = (n: number) => formatEur(n, lang);
  const hasPrev = rows.some((r) => r.prevPrice !== null);
  return (
    <Table containerClassName="border-t">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="px-4">{labels.coffee}</TableHead>
          <TableHead className="px-4 max-sm:hidden">{labels.roaster}</TableHead>
          <TableHead className="px-4 text-right">{labels.weight}</TableHead>
          <TableHead className="px-4 text-right">{labels.price}</TableHead>
          {hasPrev && <TableHead className="px-4 text-right">{labels.before}</TableHead>}
          {hasPrev && <TableHead className="px-4 text-right max-sm:hidden">{labels.change}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ row, prevPrice }) => (
          <TableRow key={`${row.url}-${row.weight_g}-${row.variant ?? ''}`}>
            <TableCell className="px-4 py-3 whitespace-normal">
              <a
                href={safeUrl(row.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                {row.name}
              </a>
              <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">{row.roaster}</span>
            </TableCell>
            <TableCell className="px-4 py-3 whitespace-normal max-sm:hidden">{row.roaster}</TableCell>
            <TableCell className="px-4 py-3 text-right tabular-nums">
              {row.weight_g} g{row.variant ? `, ${row.variant}` : ''}
            </TableCell>
            <TableCell className="px-4 py-3 text-right text-lg font-bold tabular-nums">{fmtEur(row.price)}</TableCell>
            {hasPrev && (
              <TableCell className="px-4 py-3 text-right text-muted-foreground tabular-nums">
                {prevPrice !== null && <s>{fmtEur(prevPrice)}</s>}
              </TableCell>
            )}
            {hasPrev && (
              <TableCell className="px-4 py-1 text-right tabular-nums max-sm:hidden">
                {prevPrice !== null && <PriceStep from={prevPrice} to={row.price} />}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
