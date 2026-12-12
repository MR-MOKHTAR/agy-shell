import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { agyErrorMessage, parseAgyError } from "@/lib/agyErrors";
import { cn } from "@/lib/utils";

/**
 * An error from the Rust side: a translated sentence for its code, with the original English
 * text behind a "Details" disclosure. Text without a code is shown as it is.
 */
export function ErrorDetails({ error, className }: { error: string | null | undefined; className?: string }) {
  const { t } = useTranslation();
  const { code, detail } = parseAgyError(error);
  if (!code && !detail) return null;
  return (
    <div className={cn("flex flex-col gap-1 text-xs leading-5 text-destructive", className)}>
      <p className="break-words whitespace-pre-wrap" dir="auto">
        {agyErrorMessage(error)}
      </p>
      {code && detail && (
        <Collapsible>
          <CollapsibleTrigger className="group inline-flex items-center gap-1 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {t("errors.details")}
            <ChevronDown className="size-3 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="mt-1 font-mono break-all whitespace-pre-wrap text-muted-foreground select-text" dir="ltr">
              {detail}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
