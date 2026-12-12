import { diffArrays } from "diff";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { fa } from "@/lib/rtl";

const MAX_DIFF_CHARS = 200_000;

/**
 * Split text into Unicode-safe tokens while keeping Persian/Arabic words
 * (including ZWNJ / نیم‌فاصله U+200C) intact as single tokens so cursive
 * ligatures are never broken across diff elements.
 */
function tokenize(text: string): string[] {
  return text.match(/[\p{L}\p{N}\u200C]+|\s+|[^\p{L}\p{N}\u200C\s]+/gu) ?? [];
}

function countNonWhitespace(tokens: string[]): number {
  let n = 0;
  for (const t of tokens) {
    if (/\S/u.test(t)) n++;
  }
  return n;
}

export function DiffView({ before, after }: { before: string; after: string }) {
  const { t } = useTranslation();
  const result = useMemo(() => {
    if (before.length + after.length > MAX_DIFF_CHARS) return null;
    const parts = diffArrays(tokenize(before), tokenize(after));
    let added = 0;
    let removed = 0;
    for (const part of parts) {
      if (part.added) added += countNonWhitespace(part.value);
      else if (part.removed) removed += countNonWhitespace(part.value);
    }
    return { parts, added, removed };
  }, [before, after]);

  if (!result) {
    return <p className="text-sm text-muted-foreground">{t("chat.diff.tooLong")}</p>;
  }

  const { parts, added, removed } = result;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex h-5 items-center rounded-full bg-success/15 px-2 font-medium text-success tabular-nums">
          {t("chat.diff.added", { n: fa(added) })}
        </span>
        <span className="inline-flex h-5 items-center rounded-full bg-destructive/15 px-2 font-medium text-destructive tabular-nums">
          {t("chat.diff.removed", { n: fa(removed) })}
        </span>
        {added === 0 && removed === 0 && (
          <span className="text-muted-foreground">{t("chat.diff.noDiff")}</span>
        )}
      </div>

      <div dir="auto" className="doc whitespace-pre-wrap">
        {parts.map((part, i) => {
          const text = part.value.join("");
          const onlySpace = !/\S/u.test(text);

          if (part.added) {
            return (
              <ins
                key={i}
                className={
                  onlySpace
                    ? "rounded-sm bg-success/15 no-underline"
                    : "rounded-sm bg-success/20 px-1 text-success no-underline decoration-transparent"
                }
              >
                {text}
              </ins>
            );
          }

          if (part.removed) {
            return (
              <del
                key={i}
                className={
                  onlySpace
                    ? "rounded-sm bg-destructive/10 line-through"
                    : "rounded-sm bg-destructive/15 px-1 text-destructive/90 line-through"
                }
              >
                {text}
              </del>
            );
          }

          return <span key={i}>{text}</span>;
        })}
      </div>
    </div>
  );
}
