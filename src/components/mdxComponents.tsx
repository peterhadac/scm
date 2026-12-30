import type * as React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Separator } from '@/components/ui/separator';

// Markdown elements in the MDX guides (src/content/docs) rendered through
// shadcn components, passed to <Content components={mdxComponents} />.
// Rendered statically: no client JavaScript.
const base = import.meta.env.BASE_URL.replace(/\/$/, '');

export const mdxComponents = {
  // Links within the site are written without the base: [text](/coffees/).
  a: ({ href, ...props }: React.ComponentProps<'a'>) => <a href={href && /^\/(?!\/)/.test(href) ? base + href : href} {...props} />,
  table: (props: React.ComponentProps<'table'>) => (
    <Table containerClassName="my-6 rounded-xl border bg-card" {...props} />
  ),
  // Markdown can't leave the header row out, only empty.
  thead: (props: React.ComponentProps<'thead'>) => <TableHeader className="bg-muted not-has-[th:not(:empty)]:hidden" {...props} />,
  tbody: TableBody,
  tr: TableRow,
  th: (props: React.ComponentProps<'th'>) => <TableHead className="px-4" {...props} />,
  td: (props: React.ComponentProps<'td'>) => <TableCell className="px-4 py-3 whitespace-normal" {...props} />,
  hr: () => <Separator className="my-8" />,
};
