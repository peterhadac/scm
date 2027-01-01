import { cn } from 'cn';

interface Props {
  text: string;
  link: string;
  newTab: string;
  className?: string;
}

// Half the track, four copies of at least 26vw, always covers the screen.
const COPIES = Array.from({ length: 8 }, (_, i) => i);

// The request for a tip: two crossed ribbons, one link to Ko-fi. The words are
// read out once; the drifting copies are only drawn.
export function TipRibbon({ text, link, newTab, className }: Props) {
  const band = (back: boolean) => (
    <span
      aria-hidden="true"
      className={cn(
        'absolute top-1/2 -left-[2%] flex h-12 w-[104%] -translate-y-1/2 items-center overflow-hidden bg-signpost text-spruce',
        // The shadow parts the front band from the rear one.
        back ? 'rotate-3' : '-rotate-3 shadow-[0_0_12px_rgb(16_41_31/0.35)]',
      )}
    >
      <span className={cn('t-ribbon flex w-max shrink-0', back && 't-ribbon-back')}>
        {COPIES.map((i) => (
          <span key={i} className="flex min-w-[26vw] shrink-0 items-center gap-2 pr-12 text-lg font-medium whitespace-nowrap">
            {text} <span className="font-bold underline underline-offset-4">{link}</span>
          </span>
        ))}
      </span>
    </span>
  );
  return (
    <a
      href="https://ko-fi.com/slovakcoffeemap"
      target="_blank"
      rel="noopener"
      data-place="ribbon"
      // Tall enough for a 3 degree tilt across the whole screen, and above the Ko-fi link in the corner.
      className={cn('full-bleed z-[1] block h-[calc(5.5vw+3.5rem)] overflow-hidden outline-offset-[-4px]', className)}
    >
      <span className="sr-only">
        {text} {link} {newTab}
      </span>
      {band(true)}
      {band(false)}
    </a>
  );
}
