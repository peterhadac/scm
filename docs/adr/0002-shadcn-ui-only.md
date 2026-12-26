# Every UI element comes from shadcn/ui

Every UI element on the site is a shadcn/ui component, installed with the shadcn CLI into `src/components/ui/` and edited there. shadcn decides the components and their structure; [`Design.md`](../../Design.md) decides how they look. The owner made this a binding rule on 2026-12-24, and #308 rebuilt the whole site on it. A component from 21st.dev may be added when it is built on shadcn. The few things shadcn has no equivalent for, such as the maps, are drawn by hand and listed in [`PRODUCT.md`](../../PRODUCT.md).

## Considered options

- **Astro copies of shadcn components, without React**: used from #125 for the button and badge, then replaced. Popovers and selects are built on Radix, which needs React or Preact in Astro anyway.

## Consequences

- Every page loads React for its header, about 110 KB compressed when #308 added it.
- Only components that keep state in the browser get a `client:` directive. The rest become plain HTML at build time and ship no JavaScript.
- The shadcn CLI also brings its default neutral palette and stock animations. Neither may stay: colours come from `Design.md`, and motion follows [ADR 0003](./0003-transitions-dev-only.md).
