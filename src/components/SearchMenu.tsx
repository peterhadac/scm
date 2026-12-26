import * as React from 'react';
import { ArrowUpRightIcon } from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { matchWords } from '@/lib/fold';
import type { Lang } from '@/lib/i18n';
import type { SearchEntry, SearchIndex } from '@/lib/search';

const T = {
  en: {
    title: 'Search the site',
    description: 'Find a coffee, roaster, origin or guide.',
    placeholder: 'Coffee, roaster, country or guide…',
    pages: 'Pages',
    origins: 'Origins',
    roasters: 'Roasters',
    coffees: 'Coffees',
    loading: 'Loading coffees…',
    failed: 'Coffees couldn’t be loaded. Pages still work.',
    empty: 'Nothing matches. Try fewer words.',
    newTab: '(opens in a new tab)',
  },
  sk: {
    title: 'Hľadať na webe',
    description: 'Nájdite kávu, pražiareň, krajinu alebo návod.',
    placeholder: 'Káva, pražiareň, krajina alebo návod…',
    pages: 'Stránky',
    origins: 'Pôvod',
    roasters: 'Pražiarne',
    coffees: 'Kávy',
    loading: 'Načítavame kávy…',
    failed: 'Kávy sa nepodarilo načítať. Stránky fungujú ďalej.',
    empty: 'Nič sme nenašli. Skúste menej slov.',
    newTab: '(otvorí sa v novej karte)',
  },
};

const isExternal = (href: string) => /^https?:/.test(href);

// A real link click, so the outbound-click analytics in Layout.astro see it.
function follow({ href, label }: SearchEntry) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = label;
  if (isExternal(href)) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  document.body.append(a);
  a.click();
  a.remove();
}

interface Props {
  lang: Lang;
  pages: SearchEntry[];
  indexHref: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function SearchMenu({ lang, pages, indexHref, open, onOpenChange }: Props) {
  const t = T[lang];
  const [query, setQuery] = React.useState('');
  const [index, setIndex] = React.useState<SearchIndex | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!open || index) return;
    setFailed(false);
    fetch(indexHref)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setIndex)
      .catch(() => setFailed(true));
  }, [open, index, indexHref]);

  const groups: [string, SearchEntry[]][] = [
    [t.pages, pages],
    [t.origins, index?.origins ?? []],
    [t.roasters, index?.roasters ?? []],
    // Hundreds of names are only useful once there is something to match.
    [t.coffees, query.trim() ? (index?.coffees ?? []) : []],
  ];

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.title}
      description={t.description}
      showCloseButton={false}
      className="top-[10%] translate-y-0 sm:max-w-xl"
      commandProps={{ filter: matchWords, label: t.title }}
    >
      <CommandInput value={query} onValueChange={setQuery} placeholder={t.placeholder} className="text-base" />
      <CommandList className="max-h-[min(28rem,60svh)]">
        {(index || failed) && <CommandEmpty>{t.empty}</CommandEmpty>}
        {groups.map(
          ([heading, entries]) =>
            entries.length > 0 && (
              <CommandGroup key={heading} heading={heading}>
                {entries.map((entry, i) => (
                  <CommandItem
                    key={`${entry.href}-${i}`}
                    value={`${heading}-${i}-${entry.href}`}
                    keywords={[entry.label, entry.hint]}
                    onSelect={() => {
                      onOpenChange(false);
                      follow(entry);
                    }}
                  >
                    <span className="min-w-0 truncate font-medium">{entry.label}</span>
                    <span className="ml-auto shrink-0 text-muted-foreground">{entry.hint}</span>
                    {isExternal(entry.href) && (
                      <>
                        <ArrowUpRightIcon aria-hidden="true" className="size-4!" />
                        <span className="sr-only">{t.newTab}</span>
                      </>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ),
        )}
      </CommandList>
      {!index && (
        <p role="status" className="m-0 border-t px-4 py-2 text-sm text-muted-foreground">
          {failed ? t.failed : t.loading}
        </p>
      )}
    </CommandDialog>
  );
}
