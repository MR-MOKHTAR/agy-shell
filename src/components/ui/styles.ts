// Shared class recipes for the shadcn primitives in this folder.
// Feature code should not import these; use the components instead.

/** Keyboard focus ring for buttons, toggles, tabs and other non-text controls. */
export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"

/** Text fields: input, textarea, select trigger, input group. */
export const fieldBase =
  "w-full min-w-0 rounded-lg border border-input bg-background text-sm text-foreground transition-colors duration-150 ease-out outline-none placeholder:text-muted-foreground hover:border-ring/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20"

/** Floating surfaces: popover, menu, select content, hover card. Overlays are the only layers with a shadow. */
export const overlaySurface =
  "z-50 rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay outline-hidden"

/** Enter/exit motion for floating surfaces. */
export const overlayMotion =
  "duration-150 ease-out data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 data-[side=top]:slide-in-from-bottom-1 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"

/** Rows inside menus and select lists. */
export const menuItem =
  "relative flex min-h-8 cursor-default items-center gap-2 rounded-md px-2 py-1 text-sm outline-hidden select-none transition-colors focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground"

/** Dimmed backdrop behind dialogs and sheets. */
export const scrim =
  "fixed inset-0 isolate z-50 bg-scrim duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
