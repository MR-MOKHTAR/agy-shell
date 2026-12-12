import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * A prompt variable such as {{language}}: its name and its token. Pressing it inserts the token.
 * `hint` is the tooltip ("Insert Language").
 */
export function VariableChip({
  label,
  token,
  hint,
  onInsert,
  className,
}: {
  label: string;
  /** The token as written in a prompt, e.g. "{{language}}". Always shown left to right. */
  token: string;
  hint: string;
  onInsert: () => void;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-slot="variable-chip"
          onClick={onInsert}
          className={cn(
            "inline-flex h-6 items-center gap-1 rounded-md bg-primary/10 px-2 text-xs transition-colors duration-150 ease-out outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <span className="text-muted-foreground">{label}</span>
          <code dir="ltr" className="font-mono text-primary bidi-isolate">
            {token}
          </code>
        </button>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
