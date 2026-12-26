import type * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

const textLinkVariants = cva('underline-offset-4', {
  variants: {
    variant: {
      default: 'text-link underline',
      // For lists of links, where underlining every one is noise.
      quiet: 'hover:underline',
      // Inside small grey print.
      muted: 'underline hover:text-foreground',
    },
  },
  defaultVariants: { variant: 'default' },
});

// Every link in running text. A link to another site opens in a new tab.
export function TextLink({
  variant,
  className,
  href,
  ...props
}: React.ComponentProps<'a'> & VariantProps<typeof textLinkVariants>) {
  const external = /^https?:/.test(href ?? '') && { target: '_blank', rel: 'noopener noreferrer' };
  return <a href={href} className={cn(textLinkVariants({ variant }), className)} {...external} {...props} />;
}
