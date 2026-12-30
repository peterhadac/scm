import { useRef } from 'react';
import { useSlideMotion } from '../lib/useSlideMotion';
import LightRays from './ui/light-rays';

// Light from above on the carousel's prices of the week.
export default function WeekRays() {
  const ref = useRef<HTMLDivElement>(null);
  const paused = useSlideMotion(ref, 5000);

  return (
    // The dark theme's grey text allows no more than this.
    <div ref={ref} className="size-full opacity-70 dark:opacity-20">
      {/* `lightMode` draws one plain colour, which suits the dark theme too. It
          deepens the colour given: this pale yellow comes out as Signpost Yellow. */}
      <LightRays raysColor="#ffe381" lightMode atmosphere={0} lightSpread={0.8} raySharpness={0.5} intensity={1.4} raysSpeed={paused ? 0 : 1} followMouse={false} cursorShadow={false} clickPulse={false} />
    </div>
  );
}
