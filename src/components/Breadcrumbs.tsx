import * as React from 'react';
import { cn } from 'cn';
import { HomeIcon } from 'lucide-react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import type { Crumb } from '@/lib/nav';

interface Props {
  crumbs: Crumb[];
  homeHref: string;
  labels: { home: string; breadcrumb: string };
  className?: string;
}

const plate = 'flex min-h-8 items-center gap-1.5 rounded-md px-2 font-medium';

// The trail under the header. After 21st.dev's v-breadcrumb-9: links press
// like buttons, and the page you are on sits on a plate.
export function Breadcrumbs({ crumbs, homeHref, labels, className }: Props) {
  return (
    <Breadcrumb aria-label={labels.breadcrumb} className={cn('mx-auto max-w-6xl px-4 py-2 sm:px-6', className)}>
      <BreadcrumbList className="-mx-2 my-0 list-none gap-0.5 p-0 sm:gap-1">
        <BreadcrumbItem>
          <BreadcrumbLink href={homeHref} className={`${plate} hover:bg-accent`}>
            <HomeIcon aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">{labels.home}</span>
          </BreadcrumbLink>
        </BreadcrumbItem>
        {crumbs.map(({ label, href }, i) => (
          <React.Fragment key={label}>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              {i === crumbs.length - 1 ? (
                <BreadcrumbPage className={`${plate} bg-muted`}>{label}</BreadcrumbPage>
              ) : href ? (
                <BreadcrumbLink href={href} className={`${plate} hover:bg-accent`}>{label}</BreadcrumbLink>
              ) : (
                <span className={plate}>{label}</span>
              )}
            </BreadcrumbItem>
          </React.Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
