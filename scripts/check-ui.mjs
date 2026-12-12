#!/usr/bin/env node
// UI guard: enforces the "Forbidden in feature code" rules in docs/design-system.md.
// Scans src/**/*.{ts,tsx} except src/components/ui (shadcn primitives), src/styles and
// src/lib/export (Word/PDF output, whose colours are part of the document, not the screen).
// A line can opt out with a trailing comment containing "ui-lint-allow: <reason>".
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = process.cwd();
const srcDir = join(root, "src");
const skip = [join("src", "components", "ui") + sep, join("src", "styles") + sep, join("src", "i18n", "locales") + sep, join("src", "lib", "export") + sep];

const rules = [
  { id: "color-literal", re: /#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?|oklch)\(/, msg: "color literal: use a semantic token" },
  { id: "arbitrary-value", re: /(?:^|[\s"'`{(])!?(?:[\w-]+:)*[a-z][\w-]*-\[[^\]\s]+\](?!:)/, msg: "arbitrary value: use a token or scale step" },
  { id: "inline-style", re: /\bstyle=\{\{/, msg: "inline style: use utilities" },
  { id: "physical-direction", re: /(?:^|[\s"'`:])-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr)-[\w./[\]]+|(?:^|[\s"'`:])text-(?:left|right)\b|(?:^|[\s"'`:])border-[lr]\b/, msg: "physical direction: use ms/me/ps/pe/start/end/text-start/border-s" },
  { id: "half-step", re: /(?:^|[\s"'`:])-?(?:p|px|py|ps|pe|pt|pb|m|mx|my|ms|me|mt|mb|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|bottom|start|end|translate-x|translate-y)-\d+\.5\b/, msg: "half-step spacing: use a whole step of the 4px scale" },
  { id: "icon-size", re: /(?:^|[\s"'`:])size-(?:1\.5|2\.5|3\.5|4\.5|5\.5)\b/, msg: "icon size off the scale: use size-3, size-4 or size-5" },
  { id: "h-7", re: /(?:^|[\s"'`:])(?:h|size)-7\b/, msg: "28px control: use h-control-sm (32px) or h-control" },
  { id: "shadow", re: /(?:^|[\s"'`:])shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl))?(?=[\s"'`]|$)/, msg: "shadow on a surface that does not float: use a border; floating layers use shadow-overlay" },
  { id: "radius", re: /(?:^|[\s"'`:])rounded(?:-(?:xs|xl|2xl|3xl|4xl))?(?=[\s"'`]|$)/, msg: "radius off the scale: use rounded-sm, rounded-md, rounded-lg or rounded-full" },
  { id: "raw-button", re: /<button\b/, msg: "raw <button>: use Button, IconButton, Chip or a kit component", kit: true },
  { id: "raw-palette", re: /(?:^|[\s"'`:])(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|shadow|accent|caret)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b/, msg: "raw palette color: use a semantic token" },
];

// Rules that look at class names only fire on lines with a string in them, so prose such as
// "rounded to one decimal" or `const rounded = …` is not a class.
const CLASS_RULES = new Set(["half-step", "icon-size", "h-7", "shadow", "radius"]);

// Native `title=` tooltips on HTML elements (lowercase tags). Props of components called
// `title` (PageHeader, ConfirmDialog …) are not tooltips. Keep a native title only on
// truncated text, and mark that line with ui-lint-allow.
function* nativeTitles(text) {
  const tag = /<[a-z][a-z0-9]*\b/g;
  let m;
  while ((m = tag.exec(text))) {
    let depth = 0;
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const c = text[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
      else if (depth === 0 && /\s/.test(c) && text.startsWith("title=", i + 1)) {
        yield text.slice(0, i + 1).split("\n").length;
      }
    }
  }
}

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
  if (/\.test\.tsx?$/.test(rel)) continue;
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  const allowed = (i) => lines[i].includes("ui-lint-allow") || (lines[i - 1] ?? "").includes("ui-lint-allow");
  const report = (id, msg, i) => {
    count++;
    byRule[id] = (byRule[id] ?? 0) + 1;
    if (!process.argv.includes("--summary")) console.log(`${rel}:${i + 1}  ${id}  ${msg}\n    ${lines[i].trim().slice(0, 160)}`);
  };
  // The kit's own building blocks (src/components/app) may use a raw <button> under the hood.
  const isKit = rel.startsWith(join("src", "components", "app") + sep);
  for (const lineNo of new Set(nativeTitles(text))) {
    if (!allowed(lineNo - 1)) report("native-title", "native title tooltip: use the kit Tooltip (keep title only on truncated text, with ui-lint-allow)", lineNo - 1);
  }
  lines.forEach((line, i) => {
    if (allowed(i)) return;
    const trimmed = line.trim();
    if (/^(?:\/\/|\*|\/\*|\{\/\*|import )/.test(trimmed)) return;
    for (const r of rules) {
      if (CLASS_RULES.has(r.id) && !/["'`]/.test(line)) continue;
      if (r.kit && isKit) continue;
      if (r.re.test(line)) report(r.id, r.msg, i);
    }
  });
}
if (count) {
  console.log(`\ncheck-ui: ${count} problem(s)`, byRule);
  process.exit(1);
}
console.log("check-ui: no problems");
