import { PageHeader as AppPageHeader } from "@/components/app/PageHeader";

export const NONE = "__none__";
export const MODES = ["auto", "accept-edits", "plan"] as const;

/** The title of one settings tab: the page's one heading. */
export function PageHeader({ title, hint }: { title: React.ReactNode; hint: React.ReactNode }) {
  return <AppPageHeader title={title} description={hint} />;
}
