// Adapted from Prompt Kit's CodeBlock and CodeBlockGroup
// (https://www.prompt-kit.com/c/code-block.json, MIT), via 21st.dev.
// Plain prompt text only: CodeBlockCode and shiki are intentionally omitted.
import * as React from "react"
import { cn } from "cn"

function CodeBlock({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="code-block"
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-background",
        className
      )}
      {...props}
    />
  )
}

function CodeBlockGroup({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="code-block-group"
      className={cn(
        "flex min-h-12 items-center justify-between gap-4 border-b border-border px-4 py-2 text-sm text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

export { CodeBlock, CodeBlockGroup }
