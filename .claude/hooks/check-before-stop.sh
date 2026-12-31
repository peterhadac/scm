#!/usr/bin/env bash
# Before the agent finishes: type check and unit tests, if this branch changed the site.
# Exit 2 sends the errors back to the agent. With any other code it never sees them.
cd "$CLAUDE_PROJECT_DIR" || exit 0
# It already got the errors once: let it finish instead of going round in circles.
grep -q '"stop_hook_active": *true' && exit 0

paths=(src scripts unit e2e package.json tsconfig.json)
base=$(git merge-base HEAD origin/main 2>/dev/null || echo HEAD)
changes=$(git diff "$base" -- "${paths[@]}"; git ls-files -o --exclude-standard -- "${paths[@]}" | xargs cat)
[ -n "$changes" ] || exit 0

# These very changes passed before, so a reply without new ones costs nothing.
passed="$(git rev-parse --git-dir)/passed-before-stop"
hash=$(printf '%s' "$changes" | git hash-object --stdin)
[ "$hash" = "$(cat "$passed" 2>/dev/null)" ] && exit 0

if ! out=$(pnpm -s typecheck 2>&1 && pnpm -s test:unit --reporter=line 2>&1); then
  printf '%s\n' "$out" | tail -60 >&2
  exit 2
fi
echo "$hash" > "$passed"
