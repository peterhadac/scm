import * as React from "react"
import { cn } from "cn"

// Points come ready-made for a 56 x 14 box (sparklinePoints() in
// src/lib/priceHistory.ts); the last one, today's value, gets a dot.
function Sparkline({
  points,
  className,
  ...props
}: Omit<React.ComponentProps<"svg">, "points"> & { points: string }) {
  const [cx, cy] = points.slice(points.lastIndexOf(" ") + 1).split(",")
  return (
    <svg
      data-slot="sparkline"
      viewBox="0 0 56 14"
      aria-hidden="true"
      className={cn("h-5 w-20 overflow-visible", className)}
      {...props}
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx={cx} cy={cy} r="2" fill="currentColor" />
    </svg>
  )
}

export { Sparkline }
