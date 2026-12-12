import { render, type RenderOptions } from "@testing-library/react";
import type * as React from "react";

import { TooltipProvider } from "@/components/ui/tooltip";

/** Renders with the providers the app puts around every screen (tooltips need one). */
export function renderUi(ui: React.ReactElement, options?: Omit<RenderOptions, "wrapper">) {
  return render(ui, { wrapper: ({ children }) => <TooltipProvider>{children}</TooltipProvider>, ...options });
}
