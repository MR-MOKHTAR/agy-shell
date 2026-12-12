#!/usr/bin/env node
// UI guard: enforces the "Forbidden in feature code" rules in docs/design-system.md.
// Scans src/**/*.{ts,tsx} except src/components/ui (shadcn primitives), src/styles and
// src/lib/export (Word/PDF output, whose colours are part of the document, not the screen).
// A line can opt out with a trailing comment containing "ui-lint-allow: <reason>".
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = process.cwd();
const srcDir = join(root, "src");
const skip = [join("src", "components", "ui") + sep, join("src", "styles") + sep, join("src", "locales") + sep, join("src", "lib", "export") + sep];

const rules = [
  { id: "color-literal", re: /#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?|oklch)\(/, msg: "color literal: use a semantic token" },
  { id: "arbitrary-value", re: /(?:^|[\s"'`{(])!?(?:[\w-]+:)*[a-z][\w-]*-\[[^\]\s]+\](?!:)/, msg: "arbitrary value: use a token or scale step" },
  { id: "inline-style", re: /\bstyle=\{\{/, msg: "inline style: use utilities" },
  { id: "physical-direction", re: /(?:^|[\s"'`:])-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr)-[\w./[\]]+|(?:^|[\s"'`:])text-(?:left|right)\b|(?:^|[\s"'`:])border-[lr]\b/, msg: "physical direction: use ms/me/ps/pe/start/end/text-start/border-s" },
  { id: "raw-palette", re: /(?:^|[\s"'`:])(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|shadow|accent|caret)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b/, msg: "raw palette color: use a semantic token" },
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(tsx?|jsx?)$/.test(name)) yield p;
  }
}

let count = 0;
const byRule = {};
for (const file of walk(srcDir)) {
  const rel = relative(root, file);
  if (skip.some((s) => rel.startsWith(s))) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (line.includes("ui-lint-allow") || (lines[i - 1] ?? "").includes("ui-lint-allow")) return;
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("import ")) return;
    for (const r of rules) {
      if (r.re.test(line)) {
        count++;
        byRule[r.id] = (byRule[r.id] ?? 0) + 1;
        if (!process.argv.includes("--summary")) console.log(`${rel}:${i + 1}  ${r.id}  ${r.msg}\n    ${trimmed.slice(0, 160)}`);
      }
    }
  });
}
if (count) {
  console.log(`\ncheck-ui: ${count} problem(s)`, byRule);
  process.exit(1);
}
console.log("check-ui: no problems");
