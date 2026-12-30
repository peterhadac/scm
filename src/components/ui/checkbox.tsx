import * as React from "react"
import { cn } from "cn"
import { CheckIcon } from "lucide-react"

// shadcn's Checkbox without Radix: the coffee table has one per row, and 600+
// Radix instances slowed its hydration and filtering measurably. Always
// controlled; a native button brings the keyboard and focus behaviour.
function Checkbox({
  className,
  checked,
  onCheckedChange,
  ...props
}: Omit<React.ComponentProps<"button">, "onClick"> & {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      data-slot="checkbox"
      data-state={checked ? "checked" : "unchecked"}
      className={cn(
        "peer size-4 shrink-0 rounded-[4px] border border-input shadow-xs transition-shadow outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-not-allowed disabled:border-dashed disabled:bg-muted aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground dark:bg-input/30 dark:aria-invalid:ring-destructive/40 dark:data-[state=checked]:bg-primary",
        className
      )}
      onClick={() => onCheckedChange(!checked)}
      {...props}
    >
      {checked && <CheckIcon aria-hidden="true" className="mx-auto size-3.5" />}
    </button>
  )
}

export { Checkbox }
