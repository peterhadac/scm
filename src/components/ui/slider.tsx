import * as React from "react"
import { cn } from "cn"
import { Slider as SliderPrimitive } from "radix-ui"

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  thumbProps,
  onValueChange,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & {
  // One per handle: the accessible name and value text live on the thumb,
  // the focusable part.
  thumbProps?: React.ComponentProps<typeof SliderPrimitive.Thumb>[]
}) {
  const _values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [min, max],
    [value, defaultValue, min, max]
  )

  // Radix moves the handle the moment a finger lands, even when the finger is
  // only scrolling the page. So a touch waits until it is a sideways drag or a
  // tap; the browser cancels it when it turns into a scroll.
  const touch = React.useRef<{ x: number; y: number; value: number[] | null } | null>(null)

  return (
    <SliderPrimitive.Root
      onValueChange={(next) => {
        if (touch.current) touch.current.value = next
        else onValueChange?.(next)
      }}
      onPointerDown={(e) => {
        touch.current = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY, value: null } : null
      }}
      onPointerMove={(e) => {
        if (!touch.current) return
        const across = Math.abs(e.clientX - touch.current.x)
        // Swipes slant: only a mostly sideways one is a drag.
        if (across > 8 && across > Math.abs(e.clientY - touch.current.y)) touch.current = null
      }}
      onPointerUp={(e) => {
        const tap = touch.current
        touch.current = null
        if (tap?.value && Math.abs(e.clientY - tap.y) <= 8) onValueChange?.(tap.value)
      }}
      onPointerCancel={() => {
        touch.current = null
      }}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        "relative flex w-full touch-pan-y! items-center select-none data-[disabled]:opacity-50 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className={cn(
          "relative grow overflow-hidden rounded-full bg-muted data-[orientation=horizontal]:h-1.5 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5"
        )}
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className={cn(
            "absolute bg-primary data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full"
          )}
        />
      </SliderPrimitive.Track>
      {Array.from({ length: _values.length }, (_, index) => thumbProps?.[index]).map((props, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          {...props}
          className={cn("block size-4 shrink-0 rounded-full border border-primary bg-white shadow-sm ring-ring hover:ring-4 focus-visible:ring-4 focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50", props?.className)}
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }
