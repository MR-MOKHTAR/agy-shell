import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * One entry of a page's side navigation, such as a section of Settings.
 * `active` marks the open entry (and sets aria-current); `dot` shows a small
 * "something new here" mark at the end.
 */
export function NavItem({
  active,
  icon,
  dot,
  className,
  children,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & {
  active?: boolean;
  icon?: React.ReactNode;
  dot?: boolean;
}) {
  return (
    <button
      type={type}
      data-slot="nav-item"
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-control-sm w-full items-center gap-2 rounded-md px-2 text-start text-sm transition-colors duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
        active
          ? "bg-accent font-medium text-foreground [&_svg]:text-primary"
          : "text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent/70",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {dot && <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />}
    </button>
  );
}
