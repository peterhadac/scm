import * as React from 'react';
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { matchWords } from '@/lib/fold';

interface Props {
  id: string;
  label: string;
  // Shown while nothing is chosen.
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  options: { value: string; label: string }[];
  value: string[];
  onChange: (value: string[]) => void;
  // Inside a sheet: lets the list scroll there, and leaves the keyboard closed.
  inSheet?: boolean;
  className?: string;
}

// shadcn's combobox (Popover + Command), choosing any number of options.
export function MultiSelect({
  id,
  label,
  placeholder,
  searchPlaceholder,
  emptyText,
  options,
  value,
  onChange,
  inSheet = false,
  className,
}: Props) {
  const chosen = options.filter((o) => value.includes(o.value));
  const text = chosen.length === 0 ? placeholder : chosen[0].label + (chosen.length > 1 ? ` +${chosen.length - 1}` : '');
  return (
    <Popover modal={inSheet}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-label={chosen.length ? `${label}: ${chosen.map((o) => o.label).join(', ')}` : label}
          className={cn(
            'h-10 justify-between bg-card px-3 dark:bg-card',
            chosen.length > 0 && 'border-foreground bg-secondary dark:border-foreground dark:bg-secondary',
            className,
          )}
        >
          <span className="truncate">{text}</span>
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={label}
        className="w-64 p-0"
        onOpenAutoFocus={inSheet ? (e) => e.preventDefault() : undefined}
      >
        <Command filter={matchWords} label={label}>
          <CommandInput placeholder={searchPlaceholder} className={cn(inSheet && 'text-base')} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const checked = value.includes(o.value);
                return (
                  <CommandItem
                    key={o.value}
                    value={o.value}
                    keywords={[o.label]}
                    aria-checked={checked}
                    className={cn(inSheet && 'min-h-11')}
                    onSelect={() => onChange(checked ? value.filter((v) => v !== o.value) : [...value, o.value])}
                  >
                    <CheckIcon aria-hidden="true" className={cn('text-foreground', !checked && 'opacity-0')} />
                    {o.label}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
