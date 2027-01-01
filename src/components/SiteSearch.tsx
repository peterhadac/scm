import * as React from 'react';
import { ArrowUpRightIcon, SearchIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { UI, type Lang } from '@/lib/i18n';
import type { SearchEntry, SearchIndex } from '@/lib/search';
import { suggest } from '@/lib/suggest';

const T = {
  en: {
    label: 'Search the site',
    placeholder: 'Coffee, roaster or country',
    submit: 'Search',
    pages: 'Pages',
    origins: 'Origins',
    roasters: 'Roasters',
    coffees: 'Coffees',
    failed: 'Coffees couldn’t be loaded. Pages still work.',
    empty: 'Nothing matches. Try fewer words.',
    newTab: '(opens in a new tab)',
  },
  sk: {
    label: 'Hľadať na webe',
    placeholder: 'Káva, pražiareň alebo krajina',
    submit: 'Hľadať',
    pages: 'Stránky',
    origins: 'Pôvod',
    roasters: 'Pražiarne',
    coffees: 'Kávy',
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
  a.dataset.place = 'search';
  if (isExternal(href)) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  document.body.append(a);
  a.click();
  a.remove();
}

interface Props {
  lang: Lang;
  pages: SearchEntry[];
  indexHref: string;
  // Where the search button sends the text: the coffee table, which filters by it.
  coffeesHref: string;
  className?: string;
}

// The header's search with suggestions, adapted from GooseUI's Searchbar on
// 21st.dev (https://21st.dev/@goosen-x/components/gooseui-searchbar, MIT).
export function SiteSearch({ lang, pages, indexHref, coffeesHref, className }: Props) {
  const t = T[lang];
  const id = React.useId();
  const input = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  // The marked suggestion; -1 = none, until the visitor marks one.
  const [active, setActive] = React.useState(-1);
  const [index, setIndex] = React.useState<SearchIndex | null>(null);
  const [failed, setFailed] = React.useState(false);
  const loading = React.useRef(false);

  // Fetched on first use: most visits never search.
  function load() {
    if (index || loading.current) return;
    loading.current = true;
    setFailed(false);
    fetch(indexHref)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setIndex)
      .catch(() => setFailed(true))
      .finally(() => (loading.current = false));
  }

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      input.current?.select();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const groups = React.useMemo(() => suggest({ pages, ...index }, query), [pages, index, query]);
  const options = groups.flatMap((g) => g.entries);
  const expanded = open && query.trim() !== '';
  const message = failed ? t.failed : !index ? UI[lang].loadingCoffees : options.length === 0 ? t.empty : '';

  React.useEffect(() => {
    if (expanded) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [expanded, active, id]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function pick(entry: SearchEntry) {
    close();
    // While the field has the focus, a jump within the page ignores the sticky
    // header (tailwind.css), so the place would land under it.
    input.current?.blur();
    follow(entry);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!expanded) setOpen(true);
      else if (!options.length) return;
      else if (e.key === 'ArrowDown') setActive(active + 1 < options.length ? active + 1 : 0);
      else setActive(active > 0 ? active - 1 : options.length - 1);
    } else if (e.key === 'Escape' && expanded) {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter' && expanded && options[active]) {
      e.preventDefault();
      pick(options[active]);
    }
  }

  // The button, and Enter with nothing marked: the coffee table, unless only our
  // own pages match. Then the first of them; coffees alone link to other sites.
  function onSubmit(e: React.SubmitEvent) {
    const coffees = (!index && !failed) || groups.some((g) => g.kind === 'coffees');
    if (coffees || !options.length) return;
    e.preventDefault();
    pick(options[0]);
  }

  return (
    <form role="search" action={coffeesHref} onSubmit={onSubmit} className={cn('relative flex', className)}>
      <Input
        ref={input}
        type="text"
        name="q"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        placeholder={t.placeholder}
        aria-label={t.label}
        aria-keyshortcuts="Meta+K Control+K"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded && options.length ? `${id}-list` : undefined}
        aria-activedescendant={expanded && options[active] ? `${id}-${active}` : undefined}
        value={query}
        onChange={(e) => {
          load();
          setQuery(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => {
          load();
          setOpen(true);
        }}
        onBlur={close}
        onKeyDown={onKeyDown}
        // 16px text at every width, or iOS zooms in on focus.
        className="h-full rounded-lg rounded-r-none border-r-0 bg-background px-4 text-base md:text-base focus-visible:z-1"
      />
      <Button type="submit" aria-label={t.submit} title={`${t.submit} (⌘K / Ctrl+K)`} className="h-full w-12 rounded-l-none border border-l-0 border-input">
        <SearchIcon aria-hidden="true" className="size-5" />
      </Button>
      {expanded && (
        // The popover's slot gives it the "Menu dropdown" motion.
        <div
          data-slot="popover-content"
          data-state="open"
          // Keeps the focus in the field while a suggestion is pressed.
          onMouseDown={(e) => e.preventDefault()}
          onMouseLeave={() => setActive(-1)}
          className="absolute inset-x-0 top-full z-50 mt-1 origin-top overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md"
        >
          {options.length > 0 && (
            <div id={`${id}-list`} role="listbox" aria-label={t.label} className="max-h-[min(28rem,60svh)] overflow-y-auto p-1">
              {groups.map(({ kind, entries }) => (
                <div key={kind} role="group" aria-label={t[kind]}>
                  <p aria-hidden="true" className="m-0 px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                    {t[kind]}
                  </p>
                  {entries.map((entry) => {
                    const i = options.indexOf(entry);
                    return (
                      <div
                        key={i}
                        id={`${id}-${i}`}
                        role="option"
                        aria-selected={i === active || undefined}
                        onMouseMove={() => setActive(i)}
                        onClick={() => pick(entry)}
                        className="flex min-h-10 cursor-pointer items-center gap-2 rounded-sm px-3 py-1 aria-selected:bg-accent aria-selected:text-accent-foreground"
                      >
                        <span className="min-w-0 truncate font-medium">{entry.label}</span>
                        <span className="ml-auto max-w-1/2 shrink-0 truncate text-sm text-muted-foreground">{entry.hint}</span>
                        {isExternal(entry.href) && (
                          <>
                            <ArrowUpRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                            <span className="sr-only">{t.newTab}</span>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          {message && (
            <p aria-hidden="true" className={cn('m-0 px-4 py-2 text-sm text-muted-foreground', options.length > 0 && 'border-t')}>
              {message}
            </p>
          )}
        </div>
      )}
      <span role="status" className="sr-only">
        {expanded && (message || UI[lang].suggestionCount(options.length))}
      </span>
    </form>
  );
}
