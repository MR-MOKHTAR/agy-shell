import { PageHeader as AppPageHeader } from "@/components/app/PageHeader";
import { Label } from "@/components/ui/label";

export const NONE = "__none__";
export const MODES = ["auto", "accept-edits", "plan"] as const;

/** The title of one settings tab: the page's one heading. */
export function PageHeader({ title, hint }: { title: React.ReactNode; hint: React.ReactNode }) {
  return <AppPageHeader title={title} description={hint} />;
}

/** One setting inside a `panel divide-y` group: label and help at the start, the control at the end. */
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
    <div className="flex flex-wrap items-center justify-between gap-4 py-card">
      <div className="min-w-0 flex-1">
        <Label htmlFor={htmlFor}>{label}</Label>
        {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
