import { cn } from 'cn';
import SpecularButton from './ui/specular-button';

// A link to our Ko-fi page: Spruce with a yellow light that follows the pointer
// along its edge. The canvas can't read tokens, so the light has Signpost Yellow
// and the edge the dark theme's --input written out.
export function SupportLink({ className, ...props }: React.ComponentProps<'a'>) {
  return (
    <SpecularButton
      target="_blank"
      rel="noopener noreferrer"
      radius={6}
      tint="var(--color-spruce)"
      tintOpacity={1}
      textColor="#e9f1ea"
      lineColor="#ffcd1c"
      baseColor="#5f8472"
      idleIntensity={0.6}
      thickness={1.6}
      className={cn('h-10 gap-2 px-3.5 text-sm [&_svg]:size-4 [&_svg]:text-signpost', className)}
      {...props}
    />
  );
}
