import * as React from 'react';
import { BugIcon, ChevronDownIcon, HeartIcon, MenuIcon, MonitorIcon, MoonIcon, SunIcon, XIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { daysSince } from '@/lib/coffeeTable';
import { UI, formatDaysAgo, type Lang } from '@/lib/i18n';
import { localePath } from '@/lib/lang';
import { breadcrumbs } from '@/lib/nav';
import { SupportLink } from './SupportLink';
import { SiteSearch } from './SiteSearch';
import { Wordmark } from './Wordmark';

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
  summary: { coffees: number; roasters: number; lastUpdated: string };
  // The first "now", so server and browser draw the same text.
  builtAt: number;
  // Pages of the menu that the top bar shows too.
  quickLinks: HeaderLink[];
  labels: { bug: string; support: string; supportUs: string; opensNewTab: string; switchTo: string; theme: string; language: string; menu: string; menuDescription: string; close: string };
}

type Theme = 'auto' | 'light' | 'dark';
const THEME_KEY = 'scm-theme';
const THEME_LABELS: Record<Lang, Record<Theme, string>> = {
  en: { auto: 'Auto', light: 'Light', dark: 'Dark' },
  sk: { auto: 'Auto', light: 'Svetlá', dark: 'Tmavá' },
};
const THEME_ICONS: Record<Theme, typeof SunIcon> = { auto: MonitorIcon, light: SunIcon, dark: MoonIcon };

// The bar behind these buttons has the accent colour, so hover needs another.
const TOP_BAR_BUTTON = 'hover:bg-card aria-expanded:bg-card max-md:h-10 dark:hover:bg-card';

// The theme menu. "Auto" is the absence of data-theme on <html>; the pre-paint
// script in Layout.astro applies a stored choice before first render, so this
// only has to read it.
function ThemeMenu({ label, lang }: { label: string; lang: Lang }) {
  const names = THEME_LABELS[lang];
  const themes = Object.keys(names) as Theme[];
  const [theme, setTheme] = React.useState<Theme>('auto');
  // The icon swaps only for a choice, not for the stored theme on load.
  const [animate, setAnimate] = React.useState(false);

  React.useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setTheme(t === 'light' || t === 'dark' ? t : 'auto');
  }, []);

  function choose(next: Theme) {
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
    if (next === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    setAnimate(true);
    setTheme(next);
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className={TOP_BAR_BUTTON} aria-label={`${label}: ${names[theme]}`}>
          <span aria-hidden="true" className={cn('t-swap', !animate && '*:transition-none')}>
            {themes.map((key) => {
              const Icon = THEME_ICONS[key];
              return <Icon key={key} data-active={key === theme || undefined} />;
            })}
          </span>
          {/* On phones the age of the prices needs the room. */}
          <span className="@max-[22rem]:hidden">{names[theme]}</span>
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={theme} onValueChange={(next) => choose(next as Theme)}>
          {themes.map((key) => {
            const Icon = THEME_ICONS[key];
            return (
              <DropdownMenuRadioItem key={key} value={key}>
                <Icon aria-hidden="true" />
                {names[key]}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const LANGUAGES: Record<Lang, string> = { en: 'English', sk: 'Slovensky' };

// Pictures from flag-icons (MIT): Windows has no flag emoji.
function Flag({ lang }: { lang: Lang }) {
  return <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/flags/${lang === 'en' ? 'gb' : 'sk'}.svg`} alt="" width={20} height={15} className="h-[15px] w-5 shrink-0 rounded-xs" />;
}

function LanguageMenu({ label, lang, otherLangHref }: { label: string; lang: Lang; otherLangHref: string }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className={TOP_BAR_BUTTON} aria-label={`${label}: ${lang.toUpperCase()}`}>
          <Flag lang={lang} />
          {lang.toUpperCase()}
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={lang}>
          {(Object.keys(LANGUAGES) as Lang[]).map((key) =>
            key === lang ? (
              <DropdownMenuRadioItem key={key} value={key}>
                <Flag lang={key} />
                {LANGUAGES[key]}
              </DropdownMenuRadioItem>
            ) : (
              // A link, so Layout.astro's script stores the choice.
              <DropdownMenuRadioItem key={key} value={key} asChild>
                <a className="lang-switch" href={otherLangHref} hrefLang={key} lang={key}>
                  <Flag lang={key} />
                  {LANGUAGES[key]}
                </a>
              </DropdownMenuRadioItem>
            ),
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const QUICK_LINKS: Record<Lang, string> = { en: 'Quick links', sk: 'Rýchle odkazy' };

// "Prices checked today · 1770 coffees from 98 roasters". The age counts from
// the visitor's clock: a site whose data stops is no longer rebuilt either.
function CatalogueNote({ lang, builtAt, coffees, roasters, lastUpdated }: { lang: Lang; builtAt: number } & Props['summary']) {
  const [now, setNow] = React.useState(builtAt);
  React.useEffect(() => setNow(Date.now()), []);
  if (!lastUpdated) return null;
  const ago = formatDaysAgo(daysSince(lastUpdated, now), lang);
  return (
    <p className="m-0 min-w-0 truncate text-sm text-muted-foreground @max-[20rem]:hidden">
      <strong className="font-medium text-foreground">{lang === 'sk' ? `Ceny overené ${ago}` : `Prices checked ${ago}`}</strong>
      <span className="@max-[48rem]:hidden">
        {' · '}
        {lang === 'sk'
          ? `${UI.sk.coffeeCount(coffees)}, ${UI.sk.roasterCount(roasters)}`
          : `${UI.en.coffeeCount(coffees)} from ${UI.en.roasterCount(roasters)}`}
      </span>
    </p>
  );
}

function isCurrent(href: string, currentPath: string) {
  return href === currentPath;
}

export default function SiteHeader({ entries, homeHref, currentPath, otherLangHref, lang, otherLang, searchIndexHref, coffeesHref, bugHref, supportHref, summary, builtAt, quickLinks, labels }: Props) {
  const [open, setOpen] = React.useState(false);
  const pages = entries.flatMap((entry) =>
    entry.kind === 'group'
      ? entry.items.map((item) => ({ ...item, hint: entry.label }))
      : [{ label: entry.label, href: entry.href, hint: '' }],
  );
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const currentRoute = currentPath.startsWith(base) ? currentPath.slice(base.length) || '/' : currentPath;
  const currentCrumb = breadcrumbs(localePath(currentRoute, 'en'), lang, '')[0];
  const currentGroup = currentCrumb.href ? currentCrumb.label : undefined;

  const langSwitch = (
    <Button asChild variant="secondary" size="sm">
      <a className="lang-switch" href={otherLangHref} hrefLang={otherLang}>
        {labels.switchTo}
      </a>
    </Button>
  );

  return (
    // No box of its own, or the sticky row would leave with it.
    <header className="contents" data-place="header">
      <div className="top-bar @container border-b bg-muted px-4 sm:px-6">
        <div className="mx-auto flex min-h-10 max-w-[69rem] items-center gap-1">
          <CatalogueNote lang={lang} builtAt={builtAt} {...summary} />
          <nav aria-label={QUICK_LINKS[lang]} className="ml-auto hidden @min-[48rem]:flex">
            {quickLinks.map((link) => (
              <Button key={link.href} asChild variant="ghost" size="sm" className={cn(TOP_BAR_BUTTON, 'aria-[current=page]:underline')}>
                <a href={link.href} aria-current={isCurrent(link.href, currentPath) ? 'page' : undefined}>
                  {link.label}
                </a>
              </Button>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-1 @max-[48rem]:ml-auto">
            <ThemeMenu label={labels.theme} lang={lang} />
            <LanguageMenu label={labels.language} lang={lang} otherLangHref={otherLangHref} />
          </div>
        </div>
      </div>
      {/* Below 51rem (48rem of content) the search takes a row of its own, and
          only that row stays in view: the 3rem above it scroll away, unless
          the keyboard is on something there. */}
      <div className="site-header @container sticky top-0 z-40 border-b bg-card px-4 max-[51rem]:-top-12 max-[51rem]:has-[a:focus-visible,button:not([type=submit]):focus-visible]:top-0 sm:px-6 short:static">
        <div className="mx-auto flex max-w-[69rem] flex-wrap items-center gap-x-1 @max-[9rem]:-mx-3 @min-[20.5rem]:gap-x-1.5 sm:gap-x-2 @min-[48rem]:h-14 @min-[48rem]:gap-x-4">
          <div className="flex h-14 min-w-0 items-center">
            <Wordmark href={homeHref} />
          </div>
          <SiteSearch lang={lang} pages={pages} indexHref={searchIndexHref} coffeesHref={coffeesHref} className="mb-2 h-10 basis-full @max-[48rem]:order-last @min-[48rem]:mb-0 @min-[48rem]:flex-1 @min-[48rem]:basis-0" />

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <SupportLink
              href={supportHref}
              aria-label={`${labels.support} (Ko-fi) ${labels.opensNewTab}`}
              title={labels.supportUs}
              className="gap-1.5 @max-[48rem]:has-[>svg]:px-1.5 @max-[17.5rem]:hidden"
            >
              <HeartIcon aria-hidden="true" />
              <span className="hidden @min-[48rem]:inline">{labels.support}</span>
              <span className="@min-[48rem]:hidden">Ko-fi</span>
            </SupportLink>
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button type="button" variant="secondary" size="sm" className="h-10 @max-[37rem]:w-10" aria-label={labels.menu}>
                  <MenuIcon aria-hidden="true" />
                  <span className="@max-[37rem]:hidden">{labels.menu}</span>
                </Button>
              </SheetTrigger>
              {/* The gate: two bands lead the panel in, then the links rise one
                  after another. The panel paints inside, so the bands sit behind it. */}
              <SheetContent data-place="menu" side="right" showCloseButton={false} className="menu-gate w-full border-l-0 bg-transparent shadow-none sm:max-w-[26rem]">
                <div className="h-full overflow-y-auto bg-background px-4 sm:px-8">
                  <div className="flex h-14 items-center justify-between">
                    <SheetTitle className="sr-only">{labels.menu}</SheetTitle>
                    <SheetDescription className="sr-only">{labels.menuDescription}</SheetDescription>
                    {langSwitch}
                    <SheetClose asChild>
                      <Button type="button" variant="secondary" size="sm" className="max-md:h-10">
                        {labels.close}
                        <XIcon aria-hidden="true" />
                      </Button>
                    </SheetClose>
                  </div>
                  <nav aria-label={labels.menu}>
                    <ul className="m-0 flex list-none flex-col p-0">
                      {entries.filter((entry) => entry.kind === 'link').map((entry, i) => (
                        <li key={entry.href} className="t-reveal" style={{ '--i': i + 4 } as React.CSSProperties}>
                          <a
                            href={entry.href}
                            aria-current={isCurrent(entry.href, currentPath) ? 'page' : undefined}
                            onClick={() => setOpen(false)}
                            className="t-hover -mx-2 block rounded-md px-2 font-display text-3xl font-extrabold hover:bg-accent aria-[current=page]:bg-accent"
                          >
                            {entry.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                    <Accordion type="single" collapsible defaultValue={currentGroup} className="mt-3 border-y">
                      {entries.filter((entry) => entry.kind === 'group').map((entry, i) => (
                        <AccordionItem
                          key={entry.label}
                          value={entry.label}
                          className="t-reveal"
                          style={{ '--i': i + 8 } as React.CSSProperties}
                        >
                          <AccordionTrigger className="h-11 py-0 font-display text-2xl leading-none font-bold hover:no-underline">
                            {entry.label}
                          </AccordionTrigger>
                          {/* Folding clips what sticks out: this is room for the links' plates and focus rings. */}
                          <AccordionContent className="px-3" style={{ marginInline: '-0.75rem' }}>
                            <ul className="mt-2 mb-0 list-none p-0">
                              {entry.items.map((item) => (
                                <li key={item.href}>
                                  <a
                                    href={item.href}
                                    aria-current={isCurrent(item.href, currentPath) ? 'page' : undefined}
                                    onClick={() => setOpen(false)}
                                    className="t-hover -mx-2 flex min-h-10 items-center rounded-md px-2 hover:bg-accent aria-[current=page]:bg-accent sm:min-h-8 lg:min-h-7"
                                  >
                                    {item.label}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          </AccordionContent>
                        </AccordionItem>
                      ))}
                    </Accordion>
                  </nav>
                  <div className="mt-4 mb-4 flex flex-wrap gap-2">
                    <Button asChild variant="secondary">
                      <a href={bugHref} target="_blank" rel="noopener">
                        <BugIcon aria-hidden="true" />
                        {labels.bug}
                      </a>
                    </Button>
                    <SupportLink href={supportHref}>
                      <HeartIcon aria-hidden="true" />
                      {labels.supportUs}
                      <span className="sr-only"> {labels.opensNewTab}</span>
                    </SupportLink>
                  </div>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>
    </header>
  );
}
