#!/usr/bin/env bash
set -euo pipefail

project_dir="${CLAUDE_PROJECT_DIR:-$(pwd)}"
payload="$(cat)"
file_path="$(printf '%s' "$payload" | node -e '
  let input = "";
  process.stdin.on("data", (chunk) => input += chunk);
  process.stdin.on("end", () => {
    const data = JSON.parse(input);
    process.stdout.write(data.tool_input?.file_path ?? data.tool_input?.filePath ?? "");
  });
')"

case "$file_path" in
  "$project_dir"/src/* | src/* | ./"src/"*)
    printf 'Running Astro type check after editing %s\n' "$file_path" >&2
    pnpm --dir "$project_dir" typecheck
    ;;
esac
