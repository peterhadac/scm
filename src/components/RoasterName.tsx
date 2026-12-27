import { ArrowUpRightIcon } from 'lucide-react';
import { roasterCoffeesHref } from '@/lib/roasterHref';
import { UI, type Lang } from '@/lib/i18n';
import type { MapRoaster } from '@/lib/mapData';
import { TextLink } from './TextLink';

const SHOP = { en: 'website', sk: 'web' };

// A roaster on the map page. The name leads to its coffees in our table and the
// arrow to its own site; without coffees to show, the name is that link.
export function RoasterName({ roaster: { name, url, coffeeCount }, lang }: { roaster: MapRoaster; lang: Lang }) {
  if (!coffeeCount) return url ? <TextLink variant="quiet" href={url}>{name}</TextLink> : name;
  return (
    <>
      <TextLink href={roasterCoffeesHref(name, lang)}>{name}</TextLink>
      {url && (
        <TextLink
          variant="quiet"
          href={url}
          className="ml-1 inline-flex size-6 items-center justify-center align-middle text-muted-foreground hover:text-foreground"
          aria-label={`${name}: ${SHOP[lang]} ${UI[lang].opensNewTab}`}
          title={`${name}: ${SHOP[lang]}`}
        >
          <ArrowUpRightIcon aria-hidden="true" className="size-4" />
        </TextLink>
      )}
    </>
  );
}
