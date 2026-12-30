import { useRef } from 'react';
import { useSlideMotion } from '../lib/useSlideMotion';
import MagicRings from './ui/magic-rings';

// Rings behind the carousel's V60, like those the pour makes in the water, for
// as long as one pour. They fade out before they reach the text.
export default function RecipeRings() {
  const ref = useRef<HTMLDivElement>(null);
  const paused = useSlideMotion(ref, 4800);

  return (
    <div ref={ref} className="size-full mask-radial-[closest-side] mask-radial-from-60% mask-radial-to-100% dark:opacity-80">
      {/* Signpost Yellow; a canvas can't read the token. `intro` would never rest while paused. */}
      <MagicRings color="#ffcd1c" colorTwo="#ffcd1c" ringCount={5} baseRadius={0.22} radiusStep={0.06} lineThickness={3} taper={1} speed={paused ? 0 : 0.8} intro={false} clickBurst={false} />
    </div>
  );
}
