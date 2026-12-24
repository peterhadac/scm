import { LogoIcon } from './LogoIcon';

// Icon + wordmark lockup per Design.md: "Slovak" in DM Serif Display
// (-0.02em), "COFFEE MAP" in DM Sans Light, all caps, +0.28em, nudged right
// ~5% for optical alignment. Colours come from the --wordmark-* tokens, which
// switch between the "Full colour · Light" and "· Dark" variants.
export function Wordmark({ href }: { href: string }) {
  return (
    <a
      href={href}
      className="flex min-w-0 shrink-0 items-center gap-2 rounded-md leading-[1.1] whitespace-nowrap no-underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <LogoIcon size={32} />
      <span className="flex min-w-0 flex-col items-start">
        <span className="font-serif text-xl tracking-[-0.02em] text-wordmark-slovak">Slovak</span>
        <span className="ml-[5%] font-sans text-[0.625rem] font-light tracking-[0.28em] text-wordmark-coffeemap">
          COFFEE MAP
        </span>
      </span>
    </a>
  );
}
