# All motion comes from transitions.dev

Every animation on the site is a recipe from the [transitions.dev library](https://transitions.dev/library.html), adapted in `src/styles/transitions.css`. New or changed UI uses the matching recipe, never a one-off animation. The owner made this a binding rule on 2026-12-24 (#312). Only the owner can add an exception. The Motion section of [`Design.md`](../../Design.md#motion) lists the exceptions, which recipe is used where, and what is never animated.

## Consequences

- Components from the shadcn CLI arrive with `animate-in` and `transition-all` classes, which have to be replaced with a recipe.
- All motion stops for visitors who prefer reduced motion. CSS gets this from `tailwind.css`; motion started in JavaScript has to check the setting itself.
- The switch that turns on page transitions stays inline in the `<head>` of `Layout.astro`. From the external stylesheet, the browser sometimes skipped the transition.
