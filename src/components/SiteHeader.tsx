import * as React from 'react';
import { MenuIcon, MonitorIcon, MoonIcon, SearchIcon, SunIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from '@/components/ui/navigation-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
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
  labels: { search: string; switchTo: string; theme: string; menu: string; menuDescription: string };
}

type Theme = 'auto' | 'light' | 'dark';
const THEME_KEY = 'scm-theme';
const THEME_LABELS: Record<Theme, string> = { auto: 'Auto', light: 'Light', dark: 'Dark' };
const THEME_ICONS: Record<Theme, typeof SunIcon> = { auto: MonitorIcon, light: SunIcon, dark: MoonIcon };

// Three-state theme toggle (auto → light → dark → auto). "Auto" is the
// absence of data-theme on <html>; the pre-paint script in Layout.astro
// applies a stored choice before first render, so this only has to read it.
function ThemeToggle({ label }: { label: string }) {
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

  const themes = Object.keys(THEME_LABELS) as Theme[];
  const swap = cn('t-swap', !animate && '*:transition-none');
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={cycle}
      aria-label={`${label}: ${THEME_LABELS[theme]}`}
      // The label gives way where the header is tight: phones, and beside the full menu.
      title={`${label}: ${THEME_LABELS[theme]}`}
      className="max-md:h-10"
    >
      <span aria-hidden="true" className={swap}>
        {themes.map((key) => {
          const Icon = THEME_ICONS[key];
          return <Icon key={key} data-active={key === theme || undefined} />;
        })}
      </span>
      <span aria-hidden="true" className={cn(swap, 'max-sm:hidden xl:hidden')}>
        {themes.map((key) => (
          <span key={key} data-active={key === theme || undefined}>
            {THEME_LABELS[key]}
          </span>
        ))}
      </span>
      <span aria-live="polite" className="sr-only">
        {THEME_LABELS[theme]}
      </span>
    </Button>
  );
}

function isCurrent(href: string, currentPath: string) {
  return href === currentPath;
}

export default function SiteHeader({ entries, homeHref, currentPath, otherLangHref, lang, otherLang, searchIndexHref, labels }: Props) {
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
      className="site-header sticky top-0 z-40 border-b bg-card px-4 sm:px-6 short:static"
    >
      <div className="mx-auto flex h-16 max-w-[69rem] items-center gap-1 min-[360px]:gap-1.5 sm:gap-2">
        <Wordmark href={homeHref} />

        <NavigationMenu viewport={false} className="hidden flex-1 justify-start xl:flex">
          <NavigationMenuList className="gap-0">
            {entries.map((entry) =>
              entry.kind === 'group' ? (
                <NavigationMenuItem key={entry.label}>
                  <NavigationMenuTrigger className="bg-transparent px-2">{entry.label}</NavigationMenuTrigger>
                  <NavigationMenuContent>
                    <ul className="grid w-56 gap-1">
                      {entry.items.map((item) => (
                        <li key={item.href}>
                          <NavigationMenuLink asChild active={isCurrent(item.href, currentPath)}>
                            <a href={item.href} aria-current={isCurrent(item.href, currentPath) ? 'page' : undefined}>
                              {item.label}
                            </a>
                          </NavigationMenuLink>
                        </li>
                      ))}
                    </ul>
                  </NavigationMenuContent>
                </NavigationMenuItem>
              ) : (
                <NavigationMenuItem key={entry.href}>
                  <NavigationMenuLink
                    asChild
                    active={isCurrent(entry.href, currentPath)}
                    className={cn(navigationMenuTriggerStyle(), 'bg-transparent px-2')}
                  >
                    <a href={entry.href} aria-current={isCurrent(entry.href, currentPath) ? 'page' : undefined}>
                      {entry.label}
                    </a>
                  </NavigationMenuLink>
                </NavigationMenuItem>
              ),
            )}
          </NavigationMenuList>
        </NavigationMenu>

        <div className="ml-auto flex shrink-0 items-center gap-1 min-[360px]:gap-1.5 sm:gap-2">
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
          <ThemeToggle label={labels.theme} />
          <span className="hidden sm:inline-flex">{langSwitch}</span>

          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="max-md:size-10 xl:hidden"
                aria-label={labels.menu}
              >
                <MenuIcon aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-80 max-w-[85vw] gap-0 overflow-y-auto">
              <SheetHeader>
                <SheetTitle>{labels.menu}</SheetTitle>
                <SheetDescription className="sr-only">{labels.menuDescription}</SheetDescription>
              </SheetHeader>
              <nav aria-label={labels.menu} className="flex flex-col gap-1 px-4 pb-8">
                <div className="mb-3 sm:hidden">{langSwitch}</div>
                {entries.map((entry) =>
                  entry.kind === 'group' ? (
                    <div key={entry.label} className="my-2 flex flex-col gap-1">
                      <Separator className="mb-2" />
                      <p className="px-3 text-sm font-medium text-muted-foreground">
                        {entry.label}
                      </p>
                      {entry.items.map((item) => (
                        <a
                          key={item.href}
                          href={item.href}
                          aria-current={isCurrent(item.href, currentPath) ? 'page' : undefined}
                          onClick={() => setOpen(false)}
                          className={cn(
                            buttonVariants({ variant: 'ghost' }),
                            'justify-start font-normal aria-[current=page]:bg-accent',
                          )}
                        >
                          {item.label}
                        </a>
                      ))}
                    </div>
                  ) : (
                    <a
                      key={entry.href}
                      href={entry.href}
                      aria-current={isCurrent(entry.href, currentPath) ? 'page' : undefined}
                      onClick={() => setOpen(false)}
                      className={cn(
                        buttonVariants({ variant: 'ghost' }),
                        'justify-start aria-[current=page]:bg-accent',
                      )}
                    >
                      {entry.label}
                    </a>
                  ),
                )}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
