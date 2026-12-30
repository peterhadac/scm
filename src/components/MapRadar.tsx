import { useRef } from 'react';
import { useSlideMotion } from '../lib/useSlideMotion';
import Radar from './ui/radar';

// The radar behind the carousel's map of Slovakia: two sweeps, then it rests.
export default function MapRadar() {
  const ref = useRef<HTMLDivElement>(null);
  const paused = useSlideMotion(ref, 4800);

  return (
    <div ref={ref} className="size-full">
      {/* `lightMode` darkens the colour to ink: this green comes out close to Spruce.
          No made-up targets or clutter: beside a real map they would pass for roasters. */}
      <Radar color="#66ffbf" lightMode targets={0} clutter={0} spokeCount={8} ringCount={5} speed={2.5} intro={false} brightness={1.6} glow={0.5} paused={paused} />
    </div>
  );
}
