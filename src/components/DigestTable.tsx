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
  labels: { coffee: string; roaster: string; weight: string; price: string; before: string };
}

// One table shape for the digest's price drops, price rises and new
// arrivals. New arrivals have no previous price, so that column drops out.
export default function DigestTable({ rows, lang, labels }: Props) {
  const fmtEur = (n: number) => formatEur(n, lang);
  const hasPrev = rows.some((r) => r.prevPrice !== null);
  return (
    <Table containerClassName="mb-4 rounded-xl border bg-card">
      <TableHeader className="bg-muted">
        <TableRow className="hover:bg-transparent">
          <TableHead className="px-4">{labels.coffee}</TableHead>
          <TableHead className="px-4 max-sm:hidden">{labels.roaster}</TableHead>
          <TableHead className="px-4 text-right">{labels.weight}</TableHead>
          <TableHead className="px-4 text-right">{labels.price}</TableHead>
          {hasPrev && <TableHead className="px-4 text-right">{labels.before}</TableHead>}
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
            <TableCell className="px-4 py-3 text-right font-medium tabular-nums">{fmtEur(row.price)}</TableCell>
            {hasPrev && (
              <TableCell className="px-4 py-3 text-right text-muted-foreground tabular-nums">
                {prevPrice !== null && <s>{fmtEur(prevPrice)}</s>}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
