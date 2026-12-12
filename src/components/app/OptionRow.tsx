import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * One choice in a list of choices inside a popover or panel: a language, a font, a model.
 * Give the list `role="radiogroup"` (rows get `role="radio"`) or `role="listbox"`
 * (rows get `role="option"`); `selected` sets aria-checked or aria-selected to match
 * and tints the chosen row.
 */
export function OptionRow({
  selected = false,
  role = "radio",
  className,
  type = "button",
  ...props
}: Omit<React.ComponentProps<"button">, "role"> & {
  selected?: boolean;
  role?: "radio" | "option";
}) {
  return (
    <button
      type={type}
      role={role}
      data-slot="option-row"
      aria-checked={role === "radio" ? selected : undefined}
      aria-selected={role === "option" ? selected : undefined}
      className={cn(
        "flex min-h-control-sm w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-start text-sm transition-colors duration-150 ease-out outline-none",
        "hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:bg-accent/70",
        selected && "bg-primary/10",
        className,
      )}
      {...props}
    />
  );
}
