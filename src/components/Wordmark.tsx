import { LogoIcon } from './LogoIcon';

// Icon + wordmark lockup per Design.md: the name on one line in the display
// face, always in the current foreground colour.
export function Wordmark({ href }: { href: string }) {
  return (
    <a
      href={href}
      className="mr-2 flex min-w-0 shrink-0 items-center gap-2 rounded-md whitespace-nowrap no-underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <LogoIcon size={32} />
      <span className="font-display text-2xl leading-none font-extrabold text-foreground">Slovak Coffee Map</span>
    </a>
  );
}
