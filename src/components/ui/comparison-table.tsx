// Adapted from chatcn's Comparison Table (https://chatcn.dev, via
// https://21st.dev/@aadixc0de/components/comparison-table): options side by
// side, the best value in a row marked. Streaming, its own theme and its own
// buttons are left out; it is built on this project's Table and tokens.
import * as React from "react"
import { cn } from "cn"
import { CheckIcon } from "lucide-react"

import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

interface ComparisonAttribute<T> {
  key: string
  label: string
  render: (option: T) => React.ReactNode
  // Marks the lowest value in the row; null never wins.
  lowest?: (option: T) => number | null
}

// A tie across every option is no signal.
function lowestIds<T extends { id: string }>(
  options: T[],
  valueOf: ComparisonAttribute<T>["lowest"]
) {
  const values = options.flatMap((o) => {
    const v = valueOf?.(o) ?? null
    return v === null ? [] : [{ id: o.id, v }]
  })
  const min = Math.min(...values.map((x) => x.v))
  const winners = values.filter((x) => x.v === min)
  return values.length < 2 || winners.length === values.length
    ? []
    : winners.map((x) => x.id)
}

function ComparisonTable<T extends { id: string }>({
  caption,
  attributeLabel,
  lowestLabel,
  options,
  attributes,
  renderHead,
}: {
  caption: string
  attributeLabel: string
  lowestLabel: string
  options: T[]
  attributes: ComparisonAttribute<T>[]
  renderHead: (option: T) => React.ReactNode
}) {
  const pinned = "sticky left-0 z-[1] bg-background pr-4 pl-0 text-left"
  return (
    <Table data-slot="comparison-table">
      <TableCaption className="sr-only">{caption}</TableCaption>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(pinned, "w-28 sm:w-40")}>
            <span className="sr-only">{attributeLabel}</span>
          </TableHead>
          {options.map((o) => (
            <TableHead
              key={o.id}
              className="h-auto min-w-40 px-3 py-3 align-top whitespace-normal"
            >
              {renderHead(o)}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {attributes.map((a) => {
          const best = lowestIds(options, a.lowest)
          return (
            <TableRow key={a.key} className="hover:bg-transparent">
              <TableHead
                scope="row"
                className={cn(
                  pinned,
                  "font-normal whitespace-normal text-muted-foreground"
                )}
              >
                {a.label}
              </TableHead>
              {options.map((o) => (
                <TableCell
                  key={o.id}
                  className={cn(
                    "px-3 py-3 whitespace-normal tabular-nums",
                    best.includes(o.id) && "font-bold"
                  )}
                >
                  {a.render(o)}
                  {best.includes(o.id) && (
                    <span className="ml-2 inline-flex items-center gap-1 text-xs font-medium">
                      <CheckIcon aria-hidden="true" className="size-3" />
                      {lowestLabel}
                    </span>
                  )}
                </TableCell>
              ))}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

export { ComparisonTable, type ComparisonAttribute }
