// Upstream shadcn/ui components import `cn` from the `cn` package directly;
// the Astro ports in src/components/ui import it from here. Re-exporting
// keeps both on the same class-merging engine.
export { cn } from 'cn';
