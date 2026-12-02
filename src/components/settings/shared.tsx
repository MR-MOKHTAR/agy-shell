import { Label } from "@/components/ui/label";

export const NONE = "__none__";
export const MODES = ["auto", "accept-edits", "plan"] as const;

export function PageHeader({ title, hint }: { title: React.ReactNode; hint: React.ReactNode }) {
  return (
    <div className="mb-0.5">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{hint}</p>
    </div>
  );
}

export function Row({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
      <div className="min-w-0 flex-1">
        <Label htmlFor={htmlFor} className="text-sm">
          {label}
        </Label>
        {hint && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
