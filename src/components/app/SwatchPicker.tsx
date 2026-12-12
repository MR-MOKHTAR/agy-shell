import { cn } from "@/lib/utils";

export type Swatch = {
  id: string;
  /** Name read by screen readers and shown in the tooltip-free label, e.g. "Teal". */
  label: string;
  /** Background utility for the swatch, from the token palette (e.g. a group colour's `dot`). */
  className: string;
};

/**
 * A row of round colour swatches; one is chosen at a time.
 * Used for the colour of a chat group.
 */
export function SwatchPicker({
  swatches,
  value,
  onChange,
  label,
  className,
}: {
  swatches: readonly Swatch[];
  value: string;
  onChange: (id: string) => void;
  /** What is being picked, read by screen readers ("Colour"). */
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex items-center gap-2", className)}>
      {swatches.map((s) => {
        const selected = s.id === value;
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={s.label}
            onClick={() => onChange(s.id)}
            className={cn(
              "grid size-6 place-items-center rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              s.className,
              selected ? "scale-110 ring-2 ring-ring ring-offset-2 ring-offset-background" : "opacity-75 hover:opacity-100",
            )}
          >
            {selected && <span className="size-2 rounded-full bg-background" aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}
