import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/TextLink';
import type { CoffeeRow } from '@/lib/coffees';
import { roasterCoffeesHref } from '@/lib/roasterHref';
import { formatEur, type Lang } from '@/lib/i18n';

interface Props {
  rows: CoffeeRow[];
  // Each coffee's page, by its URL at the shop.
  paths: Map<string, string>;
  lang: Lang;
  labels: { coffee: string; roaster: string; weight: string; price: string };
}

// The digest's new arrivals. Price changes are signpost plates instead.
export default function DigestTable({ rows, paths, lang, labels }: Props) {
  return (
    <Table containerClassName="border-t">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="px-4">{labels.coffee}</TableHead>
          <TableHead className="px-4 max-sm:hidden">{labels.roaster}</TableHead>
          <TableHead className="px-4 text-right">{labels.weight}</TableHead>
          <TableHead className="px-4 text-right">{labels.price}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.url}>
            <TableCell className="px-4 py-3 whitespace-normal">
              <TextLink variant="quiet" href={paths.get(row.url)} className="font-medium">
                {row.name}
              </TextLink>
              <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">
                <TextLink variant="quiet" href={roasterCoffeesHref(row.roaster, lang)}>{row.roaster}</TextLink>
              </span>
            </TableCell>
            <TableCell className="px-4 py-3 whitespace-normal max-sm:hidden">
              <TextLink variant="quiet" href={roasterCoffeesHref(row.roaster, lang)}>{row.roaster}</TextLink>
            </TableCell>
            <TableCell className="px-4 py-3 text-right tabular-nums">
              {row.weight_g} g{row.variant ? `, ${row.variant}` : ''}
            </TableCell>
            <TableCell className="px-4 py-3 text-right text-lg font-bold tabular-nums">{formatEur(row.price, lang)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
