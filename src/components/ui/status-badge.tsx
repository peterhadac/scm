import { CircleCheckIcon, CircleDashedIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"

// Adapted from 21st.dev's Status Badge
// (https://21st.dev/@serafimcloud/components/status-badge): an icon and a word.
function StatusBadge({ on, label }: { on: boolean; label: string }) {
  const Icon = on ? CircleCheckIcon : CircleDashedIcon
  return (
    <Badge
      variant="outline"
      className={on ? "bg-background" : "bg-background text-muted-foreground"}
    >
      <Icon aria-hidden="true" className={on ? "text-trail-green dark:text-foreground" : undefined} />
      {label}
    </Badge>
  )
}

export { StatusBadge }
