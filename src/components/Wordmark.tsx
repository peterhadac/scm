import { LogoIcon } from './LogoIcon';

// Icon + wordmark lockup per Design.md: the name on one line in the display
// face, always in the current foreground colour. Sized by the header's width in
// rem, so enlarged text drops the name before it pushes the menu off screen.
export function Wordmark({ href }: { href: string }) {
  return (
    <a
      href={href}
      className="flex min-w-0 shrink-0 items-center gap-2 rounded-md whitespace-nowrap no-underline focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
    >
      <LogoIcon size={32} />
      <span className="font-display text-lg leading-none font-extrabold text-foreground @max-[17.5rem]:sr-only @min-[20.5rem]:text-2xl">Slovak Coffee Map</span>
    </a>
  );
}
