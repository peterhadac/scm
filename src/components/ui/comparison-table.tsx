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
  // On phones each label gets a line of its own above the values, so nothing
  // scrolls sideways. The roles are spelled out: `display: grid` drops them.
  const row =
    "hover:bg-transparent max-sm:grid max-sm:grid-cols-[repeat(var(--options),minmax(0,1fr))]"
  return (
    <Table
      data-slot="comparison-table"
      role="table"
      className="max-sm:block"
      style={{ "--options": options.length } as React.CSSProperties}
    >
      <TableCaption className="sr-only">{caption}</TableCaption>
      <TableHeader role="rowgroup" className="max-sm:block">
        <TableRow role="row" className={row}>
          <TableHead role="columnheader" className={cn(pinned, "w-40 max-sm:sr-only")}>
            <span className="sr-only">{attributeLabel}</span>
          </TableHead>
          {options.map((o) => (
            <TableHead
              key={o.id}
              role="columnheader"
              className="h-auto px-3 py-3 align-top wrap-break-word whitespace-normal max-sm:pr-2 max-sm:pl-0 sm:min-w-40"
            >
              {renderHead(o)}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup" className="max-sm:block">
        {attributes.map((a) => {
          const best = lowestIds(options, a.lowest)
          return (
            <TableRow key={a.key} role="row" className={row}>
              <TableHead
                scope="row"
                role="rowheader"
                className={cn(
                  pinned,
                  "font-normal whitespace-normal text-muted-foreground max-sm:col-span-full max-sm:h-auto max-sm:pt-3 max-sm:text-sm"
                )}
              >
                {a.label}
              </TableHead>
              {options.map((o) => (
                <TableCell
                  key={o.id}
                  role="cell"
                  className={cn(
                    "px-3 py-3 wrap-break-word whitespace-normal tabular-nums max-sm:pt-1 max-sm:pr-2 max-sm:pl-0",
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
