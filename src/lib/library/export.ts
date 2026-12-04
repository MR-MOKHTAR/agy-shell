import { invoke } from "@tauri-apps/api/core";
import { join } from "@tauri-apps/api/path";
import { inTauri } from "@/lib/agy";
import { type Block, type Para, type Run, toText } from "@/lib/export/docmodel";
import { isRtl } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { useLibrary } from "./store";
import type { LibraryItem } from "./types";

export type BatchExportFormat = "txt" | "md" | "docx";

export interface CollectionExportError {
  itemId: string;
  title: string;
  error: string;
}

export interface CollectionExportResult {
  written: number;
  failed: number;
  errors: CollectionExportError[];
}

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

function sanitizeSegment(raw: string, fallback = "item"): string {
  const cleaned = raw
    .replace(/[\x00-\x1f\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === ".." || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

function stemOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function safeRelSegments(relDir?: string): string[] {
  if (!relDir) return [];
  return relDir
    .split(/[\\/]+/)
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== "." && seg !== "..")
    .map((seg) => sanitizeSegment(seg, "dir"));
}

async function joinSegments(base: string, segments: string[]): Promise<string> {
  if (inTauri) {
    return join(base, ...segments);
  }
  const cleanBase = base.replace(/[\\/]+$/, "");
  return [cleanBase, ...segments].filter(Boolean).join("/");
}

// ---------------------------------------------------------------------------
// Lightweight Markdown → Block[] converter for Word (.docx) & plain text export
// ---------------------------------------------------------------------------

const INLINE_RE =
  /(\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*]+)\*|_([^_]+)_)/g;

function parseInlineRuns(text: string): Run[] {
  const runs: Run[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  INLINE_RE.lastIndex = 0;

  while ((match = INLINE_RE.exec(text)) !== null) {
    if (match.index > lastIdx) {
      runs.push({ text: text.slice(lastIdx, match.index) });
    }
    if (match[2] !== undefined && match[3] !== undefined) {
      runs.push({ text: match[2], href: match[3] });
    } else if (match[4] !== undefined) {
      runs.push({ text: match[4], code: true });
    } else if (match[5] !== undefined || match[6] !== undefined) {
      runs.push({ text: match[5] ?? match[6], b: true });
    } else if (match[7] !== undefined) {
      runs.push({ text: match[7], s: true });
    } else if (match[8] !== undefined || match[9] !== undefined) {
      runs.push({ text: match[8] ?? match[9], i: true });
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < text.length) {
    runs.push({ text: text.slice(lastIdx) });
  }

  return runs.length > 0 ? runs : [{ text }];
}

function makePara(text: string, extra: Partial<Para> = {}): Para {
  return {
    kind: "p",
    runs: parseInlineRuns(text),
    rtl: isRtl(text),
    ...extra,
  };
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

/** Convert Markdown text into AgyShell's neutral `Block[]` model for `.docx` and `.txt` export. */
export function markdownToBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ kind: "pre", text: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ kind: "hr" });
      i++;
      continue;
    }

    // Heading (# .. ######)
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(makePara(headingMatch[2], { heading: headingMatch[1].length }));
      i++;
      continue;
    }

    // Markdown pipe table (header row + separator row)
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headerCells = splitTableCells(trimmed);
      const rows: Para[][][] = [
        headerCells.map((cell) => [
          {
            kind: "p",
            runs: parseInlineRuns(cell).map((r) => ({ ...r, b: true })),
            rtl: isRtl(cell),
          },
        ]),
      ];
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|")) {
        const cells = splitTableCells(lines[i]);
        rows.push(cells.map((cell) => [makePara(cell)]));
        i++;
      }
      const tableText = headerCells.join(" ");
      blocks.push({ kind: "table", rtl: isRtl(tableText), header: true, rows });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const text = quoteLines.join("\n").trim();
      if (text) blocks.push(makePara(text, { quote: true }));
      continue;
    }

    // Unordered or ordered list item
    const ulMatch = /^(\s*)[-*+]\s+(.+)$/.exec(raw);
    const olMatch = /^(\s*)(\d+[.)]|[۰-۹]+[.)]|[٠-٩]+[.)])\s+(.+)$/.exec(raw);
    if (ulMatch || olMatch) {
      const indent = (ulMatch ? ulMatch[1] : olMatch![1]).length;
      const level = Math.min(3, Math.floor(indent / 2));
      const marker = ulMatch ? "•" : olMatch![2];
      const text = (ulMatch ? ulMatch[2] : olMatch![3]).trim();
      blocks.push(makePara(text, { marker, level, tight: true }));
      i++;
      continue;
    }

    // Regular paragraph (consume consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const nextRaw = lines[i];
      const nextTrim = nextRaw.trim();
      if (
        !nextTrim ||
        /^```/.test(nextTrim) ||
        /^(?:---+|\*\*\*+|___+)$/.test(nextTrim) ||
        /^#{1,6}\s+/.test(nextTrim) ||
        /^>\s?/.test(nextTrim) ||
        /^\s*[-*+]\s+/.test(nextRaw) ||
        /^\s*(?:\d+[.)]|[۰-۹]+[.)]|[٠-٩]+[.)])\s+/.test(nextRaw) ||
        (nextTrim.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrim);
      i++;
    }
    blocks.push(makePara(paraLines.join("\n")));
  }

  return blocks;
}

// ---------------------------------------------------------------------------
// Collection export
// ---------------------------------------------------------------------------

/**
 * Export every item of a library collection into `folder`, recreating each item's
 * `relDir` subfolder structure and writing files using the existing Rust export commands.
 */
export async function exportCollection(
  collectionId: string,
  folder: string,
  format: BatchExportFormat,
): Promise<CollectionExportResult> {
  const lib = useLibrary.getState();
  const collection = lib.collections.find((c) => c.id === collectionId);
  if (!collection) {
    return { written: 0, failed: 0, errors: [] };
  }

  // Preserve collection.itemIds order, including any items linked by collectionId.
  const itemById = new Map<string, LibraryItem>();
  for (const it of lib.items) {
    if (it.collectionId === collectionId) itemById.set(it.id, it);
  }
  const orderedItems: LibraryItem[] = [];
  const seen = new Set<string>();
  for (const id of collection.itemIds) {
    const it = itemById.get(id);
    if (it) {
      orderedItems.push(it);
      seen.add(id);
    }
  }
  for (const it of itemById.values()) {
    if (!seen.has(it.id)) orderedItems.push(it);
  }

  const settings = useApp.getState().settings;
  const usedPaths = new Set<string>();
  let written = 0;
  let failed = 0;
  const errors: CollectionExportError[] = [];

  for (const item of orderedItems) {
    try {
      const text = await lib.readItemText(item.id);
      const subDirs = safeRelSegments(item.relDir);
      const rawStem = stemOf(item.sourceName || item.title || item.id);
      const cleanStem = sanitizeSegment(rawStem, item.id);

      let fileName = `${cleanStem}.${format}`;
      let outPath = await joinSegments(folder, [...subDirs, fileName]);
      let suffix = 2;
      while (usedPaths.has(outPath.toLowerCase())) {
        fileName = `${cleanStem} (${suffix++}).${format}`;
        outPath = await joinSegments(folder, [...subDirs, fileName]);
      }
      usedPaths.add(outPath.toLowerCase());

      if (!inTauri) {
        written++;
        continue;
      }

      if (format === "md") {
        await invoke("export_text", { path: outPath, text });
      } else if (format === "txt") {
        const blocks = markdownToBlocks(text);
        const plain = blocks.length > 0 ? toText(blocks) : text;
        await invoke("export_text", { path: outPath, text: plain });
      } else {
        const blocks = markdownToBlocks(text);
        await invoke("export_docx", {
          path: outPath,
          blocks,
          title: item.title || cleanStem,
          font: settings.exportFont.trim() || "B Nazanin",
          size: settings.exportFontSize || 14,
          justify: settings.exportJustify,
        });
      }

      written++;
    } catch (err) {
      failed++;
      errors.push({
        itemId: item.id,
        title: item.title || item.sourceName,
        error: String(err),
      });
    }
  }

  return { written, failed, errors };
}
