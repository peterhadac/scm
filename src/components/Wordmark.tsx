import * as React from 'react';
import beans from '@/assets/wordmark-beans.mp4';
import { LogoIcon } from './LogoIcon';

const NAME = 'Slovak Coffee Map';

// Icon + wordmark lockup per Design.md: the name on one line in the display
// face. Sized by the header's width in rem, so enlarged text drops the name
// before it pushes the menu off screen.
// Falling coffee beans play inside the letters. The plain text stays below, so
// the name shows before the video loads, without JavaScript and with reduced
// motion. The video lasts under 5 seconds: longer would need a pause button.
export function Wordmark({ href }: { href: string }) {
  const video = React.useRef<HTMLVideoElement>(null);

  function play() {
    if (!video.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Too narrow for the name, or high contrast: don't download what nobody sees.
    if (video.current.offsetWidth < 2) return;
    // React leaves "muted" out of the server HTML, and only muted video may start itself.
    video.current.muted = true;
    // A browser that refuses (e.g. to save power) leaves the plain text.
    video.current.play().catch(() => {});
  }

  React.useEffect(() => {
    if (document.readyState === 'complete') return play();
    window.addEventListener('load', play, { once: true });
    return () => window.removeEventListener('load', play);
  }, []);

  return (
    <a
      href={href}
      onPointerEnter={play}
      onFocus={play}
      className="flex min-w-0 shrink-0 items-center gap-2 rounded-md whitespace-nowrap no-underline focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
    >
      <LogoIcon size={32} />
      <span className="relative font-display text-lg leading-none font-extrabold text-foreground @max-[20.5rem]:sr-only @min-[23rem]:text-2xl">
        {NAME}
        <svg aria-hidden="true" className="absolute size-0">
          <clipPath id="wordmark-letters">
            {/* The font's baseline in a line 1em high. */}
            <text y="0.8em">{NAME}</text>
          </clipPath>
        </svg>
        {/* Inverted in the dark theme: dark beans become light ones of the same hue. */}
        <video
          ref={video}
          src={beans}
          muted
          playsInline
          preload="none"
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          className="pointer-events-none absolute inset-0 size-full object-cover [clip-path:url(#wordmark-letters)] dark:hue-rotate-180 dark:invert forced-colors:hidden"
        />
      </span>
    </a>
  );
}
