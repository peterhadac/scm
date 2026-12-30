import { useRef } from 'react';
import { useSlideMotion } from '../lib/useSlideMotion';
import Galaxy from './ui/galaxy';

// Stars behind the carousel's two Spruce slides, the first and the AI one.
export default function SlideGalaxy() {
  const ref = useRef<HTMLDivElement>(null);
  const paused = useSlideMotion(ref, 5000);

  return (
    <div ref={ref} className="size-full">
      {/* Signpost Yellow and the light text colour; a canvas can't read the tokens. Two
          layers at one pixel per pixel: with its defaults it is slow without a graphics card. */}
      <Galaxy starColors={['#ffcd1c', '#e9f1ea']} opacity={0.7} density={1} layers={2} dpr={1} glowIntensity={0.4} flareIntensity={0.15} rotationSpeed={0.03} mouseInteraction={false} clickWarp={false} intro={false} disableAnimation={paused} />
    </div>
  );
}
