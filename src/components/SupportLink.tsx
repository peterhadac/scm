import { cn } from 'cn';
import { buttonVariants } from './ui/button';

// A link to our Ko-fi page, the only solid Spruce button.
export function SupportLink({ className, ...props }: React.ComponentProps<'a'>) {
  return <a target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: 'solid' }), className)} {...props} />;
}
