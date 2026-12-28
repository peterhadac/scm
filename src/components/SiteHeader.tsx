import * as React from 'react';
import { BugIcon, CoffeeIcon, HeartIcon, MenuIcon, MonitorIcon, MoonIcon, SearchIcon, SunIcon, XIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { Lang } from '@/lib/i18n';
import { Wordmark } from './Wordmark';

// Loaded on first use: most visits never open it.
const SearchMenu = React.lazy(() => import('./SearchMenu'));

export interface HeaderLink {
  label: string;
  href: string;
}
export type HeaderEntry =
  | ({ kind: 'link' } & HeaderLink)
  | { kind: 'group'; label: string; items: HeaderLink[] };

interface Props {
  entries: HeaderEntry[];
  homeHref: string;
  currentPath: string;
  otherLangHref: string;
  lang: Lang;
  otherLang: Lang;
  searchIndexHref: string;
  coffeesHref: string;
  bugHref: string;
  supportHref: string;
  labels: { coffees: string; allCoffees: string; bug: string; support: string; supportUs: string; opensNewTab: string; search: string; switchTo: string; theme: string; menu: string; menuDescription: string; close: string };
}

type Theme = 'auto' | 'light' | 'dark';
const THEME_KEY = 'scm-theme';
const THEME_LABELS: Record<Lang, Record<Theme, string>> = {
  en: { auto: 'Auto', light: 'Light', dark: 'Dark' },
  sk: { auto: 'Auto', light: 'Svetlá', dark: 'Tmavá' },
};
const THEME_ICONS: Record<Theme, typeof SunIcon> = { auto: MonitorIcon, light: SunIcon, dark: MoonIcon };

// Three-state theme toggle (auto → light → dark → auto). "Auto" is the
// absence of data-theme on <html>; the pre-paint script in Layout.astro
// applies a stored choice before first render, so this only has to read it.
function ThemeToggle({ label, lang }: { label: string; lang: Lang }) {
  const names = THEME_LABELS[lang];
  const [theme, setTheme] = React.useState<Theme>('auto');
  // Off until the first click, so restoring a stored theme on load doesn't animate.
  const [animate, setAnimate] = React.useState(false);

  React.useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setTheme(t === 'light' || t === 'dark' ? t : 'auto');
  }, []);

  function cycle() {
    const next: Theme = theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
    if (next === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    setAnimate(true);
    setTheme(next);
  }

  const themes = Object.keys(names) as Theme[];
  const swap = cn('t-swap', !animate && '*:transition-none');
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={cycle}
      aria-label={`${label}: ${names[theme]}`}
      // The label gives way where the header is tight: phones.
      title={`${label}: ${names[theme]}`}
      className="max-md:h-10"
    >
      <span aria-hidden="true" className={swap}>
        {themes.map((key) => {
          const Icon = THEME_ICONS[key];
          return <Icon key={key} data-active={key === theme || undefined} />;
        })}
      </span>
      <span aria-hidden="true" className={cn(swap, '@max-[37rem]:hidden')}>
        {themes.map((key) => (
          <span key={key} data-active={key === theme || undefined}>
            {names[key]}
          </span>
        ))}
      </span>
      <span aria-live="polite" className="sr-only">
        {names[theme]}
      </span>
    </Button>
  );
}

function isCurrent(href: string, currentPath: string) {
  return href === currentPath;
}

export default function SiteHeader({ entries, homeHref, currentPath, otherLangHref, lang, otherLang, searchIndexHref, coffeesHref, bugHref, supportHref, labels }: Props) {
  const [open, setOpen] = React.useState(false);
  // null until first opened, which is when the menu's code is fetched.
  const [searchOpen, setSearchOpen] = React.useState<boolean | null>(null);
  const pages = entries.flatMap((entry) =>
    entry.kind === 'group'
      ? entry.items.map((item) => ({ ...item, hint: entry.label }))
      : [{ label: entry.label, href: entry.href, hint: '' }],
  );

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      setSearchOpen((was) => !was);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const langSwitch = (
    <Button asChild variant="outline" size="sm">
      <a className="lang-switch" href={otherLangHref} hrefLang={otherLang}>
        {labels.switchTo}
      </a>
    </Button>
  );

  return (
    <header
      className="site-header @container sticky top-0 z-40 border-b bg-card px-4 sm:px-6 short:static"
    >
      {/* The narrowest phones with 200% text: the padding, doubled too, gives way. */}
      <div className="mx-auto flex h-16 max-w-[69rem] items-center gap-1 @max-[9rem]:-mx-3 @min-[20.5rem]:gap-1.5 sm:gap-2">
        <Wordmark href={homeHref} />

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          {/* All coffees stays in the menu on compact screens to make room for support. */}
          <Button asChild variant="outline" size="sm" className="max-md:h-10 max-sm:w-10 @max-[48rem]:hidden">
            <a
              href={coffeesHref}
              title={labels.allCoffees}
              aria-current={isCurrent(coffeesHref, currentPath) ? 'page' : undefined}
            >
              <CoffeeIcon aria-hidden="true" />
              <span className="max-sm:sr-only">{labels.coffees}</span>
            </a>
          </Button>
          <Button asChild size="sm" className="max-md:h-10 @max-[48rem]:px-1 @max-[17.5rem]:hidden">
            <a
              href={supportHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${labels.support} (Ko-fi) ${labels.opensNewTab}`}
              title={labels.supportUs}
            >
              <HeartIcon aria-hidden="true" />
              <span className="hidden @min-[48rem]:inline">{labels.support}</span>
              <span className="@min-[48rem]:hidden">Ko-fi</span>
            </a>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="max-md:size-10"
            aria-label={labels.search}
            aria-keyshortcuts="Meta+K Control+K"
            title={`${labels.search} (⌘K / Ctrl+K)`}
            onClick={() => setSearchOpen(true)}
          >
            <SearchIcon aria-hidden="true" />
          </Button>
          {searchOpen !== null && (
            <React.Suspense fallback={null}>
              <SearchMenu lang={lang} pages={pages} indexHref={searchIndexHref} open={searchOpen} onOpenChange={setSearchOpen} />
            </React.Suspense>
          )}
          <ThemeToggle label={labels.theme} lang={lang} />
          <span className="hidden @min-[48rem]:inline-flex">{langSwitch}</span>

          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button type="button" size="sm" className="max-md:h-10 @max-[37rem]:w-10" aria-label={labels.menu}>
                <MenuIcon aria-hidden="true" />
                <span className="@max-[37rem]:hidden">{labels.menu}</span>
              </Button>
            </SheetTrigger>
            {/* The gate: two bands lead the panel in, then the links rise one
                after another. The panel paints inside, so the bands sit behind it. */}
            <SheetContent side="right" showCloseButton={false} className="menu-gate w-full border-l-0 bg-transparent shadow-none sm:max-w-2xl">
              <div className="h-full overflow-y-auto bg-background px-4 pb-8 sm:px-8">
                <div className="flex h-16 items-center justify-between">
                  <SheetTitle className="sr-only">{labels.menu}</SheetTitle>
                  <SheetDescription className="sr-only">{labels.menuDescription}</SheetDescription>
                  {langSwitch}
                  <SheetClose asChild>
                    <Button type="button" variant="outline" size="sm" className="max-md:h-10">
                      {labels.close}
                      <XIcon aria-hidden="true" />
                    </Button>
                  </SheetClose>
                </div>
                <nav aria-label={labels.menu} className="grid items-start gap-x-8 gap-y-6 pt-2 sm:grid-cols-2">
                  <ul className="m-0 flex list-none flex-col p-0 sm:col-span-2">
                    {entries.filter((entry) => entry.kind === 'link').map((entry, i) => (
                      <li key={entry.href} className="t-reveal" style={{ '--i': i + 4 } as React.CSSProperties}>
                        <a
                          href={entry.href}
                          aria-current={isCurrent(entry.href, currentPath) ? 'page' : undefined}
                          onClick={() => setOpen(false)}
                          className="t-hover -mx-2 block rounded-md px-2 py-1 font-display text-5xl leading-none font-extrabold hover:bg-accent aria-[current=page]:bg-accent"
                        >
                          {entry.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                  {entries.filter((entry) => entry.kind === 'group').map((entry, i) => (
                    <div
                      key={entry.label}
                      // The long coffee list takes the left column, the short ones stack beside it.
                      className={cn('t-reveal border-t pt-4', i === 0 && 'sm:row-span-2')}
                      style={{ '--i': i + 8 } as React.CSSProperties}
                    >
                      <p className="m-0 font-display text-3xl leading-none font-bold">{entry.label}</p>
                      <ul className="mt-2 mb-0 list-none p-0">
                        {entry.items.map((item) => (
                          <li key={item.href}>
                            <a
                              href={item.href}
                              aria-current={isCurrent(item.href, currentPath) ? 'page' : undefined}
                              onClick={() => setOpen(false)}
                              className="t-hover -mx-2 flex min-h-10 items-center rounded-md px-2 hover:bg-accent aria-[current=page]:bg-accent sm:min-h-8"
                            >
                              {item.label}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </nav>
                <Button asChild variant="outline" className="mt-8">
                  <a href={bugHref} target="_blank" rel="noopener noreferrer">
                    <BugIcon aria-hidden="true" />
                    {labels.bug}
                  </a>
                </Button>
                <Button asChild className="mt-4">
                  <a href={supportHref} target="_blank" rel="noopener noreferrer">
                    <HeartIcon aria-hidden="true" />
                    {labels.supportUs}
                    <span className="sr-only"> {labels.opensNewTab}</span>
                  </a>
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
