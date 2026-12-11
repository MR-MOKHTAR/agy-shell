import vazirArabicUrl from "@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2?url";
import vazirLatinExtUrl from "@fontsource-variable/vazirmatn/files/vazirmatn-latin-ext-wght-normal.woff2?url";
import vazirLatinUrl from "@fontsource-variable/vazirmatn/files/vazirmatn-latin-wght-normal.woff2?url";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { documentDir, homeDir, join } from "@tauri-apps/api/path";
import { save } from "@tauri-apps/plugin-dialog";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";

import i18n from "@/i18n";
import { type Block, type Para, type Run, readDocument, toPrintHtml, toText } from "@/lib/export/docmodel";
import { nameOf } from "@/lib/io";
import { markdownToBlocks } from "@/lib/export/markdown";
import { isRtl } from "@/lib/rtl";
import { type ChatMessage, type ExportFormat, useApp } from "@/lib/store";
import { taskTitleForMessage } from "@/lib/tasks";

const inTauri = isTauri();

export const EXPORT_FONTS = [
  "B Nazanin",
  "B Lotus",
  "B Mitra",
  "Vazirmatn",
  "IRANSans",
  "Traditional Arabic",
  "Times New Roman",
] as const;

export const EXPORT_FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24] as const;

/** Locate the rendered Markdown container for a specific assistant message. */
export function findAnswerDocElement(messageId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(messageId)}"] .doc`);
}

/** Find the newest finished assistant answer in the currently open chat. */
export function findLatestFinishedAnswer(): { msg: ChatMessage; el: HTMLElement | null } | null {
  const s = useApp.getState();
  const sess = s.activeSessionId ? s.sessions.find((x) => x.id === s.activeSessionId) : undefined;
  if (!sess) return null;
  for (let i = sess.messages.length - 1; i >= 0; i--) {
    const m = sess.messages[i];
    if (m.role === "assistant" && m.id !== s.running?.messageId && m.text.trim().length > 0) {
      return { msg: m, el: findAnswerDocElement(m.id) };
    }
  }
  return null;
}

function buildBlocks(el: HTMLElement | null | undefined, fallbackText: string): Block[] {
  if (el && el.textContent?.trim()) {
    const blocks = readDocument(el);
    if (blocks.length > 0) return blocks;
  }
  const clean = fallbackText.trim();
  if (!clean) return [];
  const parsed = markdownToBlocks(clean);
  if (parsed.length > 0) return parsed;
  return clean.split(/\n{2,}/).map((para) => ({
    kind: "p",
    runs: [{ text: para }],
    rtl: isRtl(para),
  }));
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function runsToSimpleHtml(runs: Run[]): string {
  return runs
    .map((r) => {
      let h = escHtml(r.text).replace(/\n/g, "<br>");
      if (r.code) h = `<code>${h}</code>`;
      if (r.b) h = `<strong>${h}</strong>`;
      if (r.i) h = `<em>${h}</em>`;
      if (r.s) h = `<del>${h}</del>`;
      if (r.href) h = `<a href="${escHtml(r.href)}">${h}</a>`;
      return h;
    })
    .join("");
}

function paraToSimpleHtml(p: Para): string {
  const dir = p.rtl ? "rtl" : "ltr";
  const inner = runsToSimpleHtml(p.runs);
  if (p.heading) {
    const tag = `h${Math.min(Math.max(p.heading, 1), 6)}`;
    return `<${tag} dir="${dir}">${inner}</${tag}>`;
  }
  if (p.quote) {
    return `<blockquote dir="${dir}"><p dir="${dir}">${inner}</p></blockquote>`;
  }
  if (p.marker) {
    return `<p dir="${dir}">${escHtml(p.marker)} ${inner}</p>`;
  }
  return `<p dir="${dir}">${inner}</p>`;
}

function blocksToPrintContentHtml(blocks: Block[]): string {
  return blocks
    .map((b) => {
      if (b.kind === "hr") return "<hr>";
      if (b.kind === "pre") return `<pre dir="ltr"><code>${escHtml(b.text)}</code></pre>`;
      if (b.kind === "p") return paraToSimpleHtml(b);
      const rows = b.rows
        .map(
          (row, ri) =>
            "<tr>" +
            row
              .map((cell) => {
                const tag = b.header && ri === 0 ? "th" : "td";
                const body = cell.map((p) => paraToSimpleHtml(p)).join("");
                return `<${tag}>${body}</${tag}>`;
              })
              .join("") +
            "</tr>",
        )
        .join("");
      return `<table dir="${b.rtl ? "rtl" : "ltr"}">${rows}</table>`;
    })
    .join("\n");
}

function resolveAnswerHtml(el: HTMLElement | null | undefined, fallbackText: string, blocks?: Block[]): string {
  if (el && el.innerHTML.trim()) return el.innerHTML;
  if (blocks && blocks.length > 0) return blocksToPrintContentHtml(blocks);
  const clean = fallbackText.trim();
  if (!clean) return "";
  const parsed = markdownToBlocks(clean);
  if (parsed.length > 0) return blocksToPrintContentHtml(parsed);
  return clean
    .split(/\n{2,}/)
    .map((p) => `<p dir="auto">${escHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

function formatTimestamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}-${p(date.getMinutes())}`;
}

function formatPrintDate(date = new Date()): string {
  const lang = i18n.language || "fa";
  const locale = lang.startsWith("en") ? "en-US" : lang.startsWith("ar") ? "ar" : "fa-IR";
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[\x00-\x1f\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  if (!cleaned || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) {
    return "agyshell";
  }
  return cleaned;
}

function parentDir(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (i < 0) return "";
  if (i === 0) return path.slice(0, 1);
  if (i === 2 && /^[a-zA-Z]:/.test(path)) return path.slice(0, 3);
  return path.slice(0, i);
}

async function defaultExportDir(): Promise<string> {
  try {
    return await documentDir();
  } catch {
    try {
      return await homeDir();
    } catch {
      return "";
    }
  }
}

function downloadInBrowser(content: string, fileName: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

function absAssetUrl(url: string): string {
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return url;
  }
}

/** Font CSS for iframe srcdoc printing, backed by the app's bundled @fontsource-variable/vazirmatn woff2 files. */
function bundledVazirmatnCss(): string {
  const arabic = absAssetUrl(vazirArabicUrl);
  const latinExt = absAssetUrl(vazirLatinExtUrl);
  const latin = absAssetUrl(vazirLatinUrl);
  return `@page { size: A4; margin: 18mm 19mm 19mm 19mm; }
@font-face {
  font-family: 'Vazirmatn';
  font-style: normal;
  font-weight: 100 900;
  font-display: block;
  src: url('${arabic}') format('woff2');
  unicode-range: U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC,U+102E0-102FB,U+10E60-10E7E,U+10EC2-10EC4,U+10EFC-10EFF,U+1EE00-1EE03,U+1EE05-1EE1F,U+1EE21-1EE22,U+1EE24,U+1EE27,U+1EE29-1EE32,U+1EE34-1EE37,U+1EE39,U+1EE3B,U+1EE42,U+1EE47,U+1EE49,U+1EE4B,U+1EE4D-1EE4F,U+1EE51-1EE52,U+1EE54,U+1EE57,U+1EE59,U+1EE5B,U+1EE5D,U+1EE5F,U+1EE61-1EE62,U+1EE64,U+1EE67-1EE6A,U+1EE6C-1EE72,U+1EE74-1EE77,U+1EE79-1EE7C,U+1EE7E,U+1EE80-1EE89,U+1EE8B-1EE9B,U+1EEA1-1EEA3,U+1EEA5-1EEA9,U+1EEAB-1EEBB,U+1EEF0-1EEF1;
}
@font-face {
  font-family: 'Vazirmatn';
  font-style: normal;
  font-weight: 100 900;
  font-display: block;
  src: url('${latinExt}') format('woff2');
  unicode-range: U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF;
}
@font-face {
  font-family: 'Vazirmatn';
  font-style: normal;
  font-weight: 100 900;
  font-display: block;
  src: url('${latin}') format('woff2');
  unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;
}`;
}

async function waitFonts(doc: Document | null | undefined, timeoutMs = 2000): Promise<void> {
  if (!doc?.fonts?.ready) return;
  await Promise.race([
    doc.fonts.ready.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

async function printViaIframe(
  contentHtml: string,
  title: string,
  rtl: boolean,
  dateLabel: string,
): Promise<void> {
  const html = toPrintHtml(contentHtml, title, {
    rtl,
    dateLabel,
    fontsCss: bundledVazirmatnCss(),
  });

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    iframe.remove();
  };

  await new Promise<void>((resolve, reject) => {
    const loadTimer = setTimeout(() => {
      cleanup();
      reject(new Error("Print frame load timed out"));
    }, 5000);

    iframe.onload = () => {
      clearTimeout(loadTimer);
      void (async () => {
        try {
          const win = iframe.contentWindow;
          if (!win || typeof win.print !== "function") {
            throw new Error("Iframe printing is not supported");
          }
          await waitFonts(iframe.contentDocument, 2000);
          win.addEventListener("afterprint", cleanup, { once: true });
          setTimeout(cleanup, 60_000);
          win.focus();
          win.print();
          resolve();
        } catch (err) {
          cleanup();
          reject(err);
        }
      })();
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

async function printViaWebview(
  contentHtml: string,
  title: string,
  rtl: boolean,
  dateLabel: string,
): Promise<void> {
  const existing = document.getElementById("agyshell-print-root");
  existing?.remove();

  const root = document.createElement("div");
  root.id = "agyshell-print-root";
  root.dir = rtl ? "rtl" : "ltr";
  root.innerHTML = `<header class="doc-header"><span class="doc-title" dir="auto">${escHtml(title)}</span>${
    dateLabel ? `<span class="doc-date" dir="auto">${escHtml(dateLabel)}</span>` : ""
  }</header><main>${contentHtml}</main>`;

  const prevTitle = document.title;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.documentElement.classList.remove("agyshell-printing");
    document.title = prevTitle;
    root.remove();
  };

  document.body.appendChild(root);
  document.documentElement.classList.add("agyshell-printing");
  if (title) document.title = title;

  try {
    await waitFonts(document, 1500);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    window.addEventListener("afterprint", cleanup, { once: true });
    setTimeout(cleanup, 60_000);
    window.print();
  } catch (err) {
    cleanup();
    throw err;
  }
}

async function printAnswerViaDialog(
  contentHtml: string,
  title: string,
  rtl: boolean,
  dateLabel: string,
): Promise<boolean> {
  toast.info(i18n.t("export.toasts.printDialogHint"), { duration: 8000 });
  try {
    await printViaIframe(contentHtml, title, rtl, dateLabel);
    return true;
  } catch {
    try {
      await printViaWebview(contentHtml, title, rtl, dateLabel);
      return true;
    } catch (err) {
      toast.error(i18n.t("export.toasts.printFailed"), { description: String(err) });
      return false;
    }
  }
}

export function exportFormatLabel(format: ExportFormat): string {
  switch (format) {
    case "docx":
      return i18n.t("export.formats.word");
    case "pdf":
      return i18n.t("export.formats.pdf");
    case "txt":
      return i18n.t("export.formats.plainText");
    case "md":
      return i18n.t("export.formats.markdown");
  }
}

function exportFilterName(format: ExportFormat): string {
  switch (format) {
    case "docx":
      return i18n.t("export.filters.word");
    case "pdf":
      return i18n.t("export.filters.pdf");
    case "txt":
      return i18n.t("export.filters.plainText");
    case "md":
      return i18n.t("export.filters.markdown");
  }
}

export interface SaveDocumentTarget {
  title: string;
  text: string;
  el?: HTMLElement | null;
}

/** Build a temporary Word (.docx) file and open it directly in Word / the default .docx app. */
export async function openDocumentInWord(target: SaveDocumentTarget): Promise<boolean> {
  const state = useApp.getState();
  const blocks = buildBlocks(target.el, target.text);
  const rawMarkdown = target.text.trim();
  if (!rawMarkdown && blocks.length === 0) {
    toast.error(i18n.t("export.toasts.noResult"));
    return false;
  }

  if (!inTauri) {
    toast.info(i18n.t("export.toasts.desktopOnlyOpenWord"));
    return false;
  }

  const title = target.title.trim() || i18n.t("chat.assistant.resultTitle");
  const fileName = `${sanitizeFileName(title)} ${formatTimestamp()}.docx`;

  const toastId = toast.loading(i18n.t("export.toasts.openingInWord"));
  try {
    const path = await invoke<string>("temp_export_path", { fileName });
    await invoke("export_docx", {
      path,
      blocks,
      title,
      font: state.settings.exportFont.trim() || "B Nazanin",
      size: state.settings.exportFontSize || 14,
      justify: state.settings.exportJustify,
    });
    await openPath(path);
    toast.success(i18n.t("export.toasts.openedInWord"), {
      id: toastId,
      duration: 10000,
      action: {
        label: i18n.t("export.actions.savePermanently"),
        onClick: () => {
          void saveDocument("docx", target);
        },
      },
    });
    return true;
  } catch (e) {
    toast.error(i18n.t("export.toasts.openInWordFailed"), {
      id: toastId,
      description: String(e),
    });
    return false;
  }
}

/** Build a temporary Word (.docx) file for a chat answer and open it in Word. */
export async function openAnswerInWord(target: { msg: ChatMessage; el?: HTMLElement | null }): Promise<boolean> {
  const state = useApp.getState();
  const title =
    taskTitleForMessage(target.msg.taskId, target.msg.taskTitle, state.tasks) ||
    i18n.t("chat.assistant.resultTitle");
  return openDocumentInWord({
    title,
    text: target.msg.text,
    el: target.el ?? findAnswerDocElement(target.msg.id),
  });
}

/** Export a rendered document or Markdown text as Word (.docx), PDF (.pdf), plain text (.txt), or Markdown (.md). */
export async function saveDocument(format: ExportFormat, target: SaveDocumentTarget): Promise<boolean> {
  const state = useApp.getState();
  const blocks = buildBlocks(target.el, target.text);
  const rawMarkdown = target.text.trim();
  if (!rawMarkdown && blocks.length === 0) {
    toast.error(i18n.t("export.toasts.noResult"));
    return false;
  }

  state.updateSettings({ lastExportFormat: format });

  const title = target.title.trim() || i18n.t("chat.assistant.resultTitle");
  const fileName = `${sanitizeFileName(title)} ${formatTimestamp()}.${format}`;

  if (format === "pdf") {
    const contentHtml = resolveAnswerHtml(target.el, rawMarkdown, blocks);
    const plain = toText(blocks) || rawMarkdown;
    const rtl = isRtl(plain);
    const dateLabel = formatPrintDate();

    if (!inTauri) {
      return printAnswerViaDialog(contentHtml, title, rtl, dateLabel);
    }

    const hasBrowser = await invoke<boolean>("pdf_browser_available").catch(() => false);
    if (!hasBrowser) {
      return printAnswerViaDialog(contentHtml, title, rtl, dateLabel);
    }

    const dir = state.settings.lastExportDir || (await defaultExportDir());
    const defaultPath = dir ? await join(dir, fileName) : fileName;

    const path = await save({
      title: i18n.t("export.saveDialogTitle", { format: exportFormatLabel("pdf") }),
      defaultPath,
      filters: [{ name: exportFilterName("pdf"), extensions: ["pdf"] }],
    });
    if (!path) return false;

    const savedDir = parentDir(path);
    if (savedDir) state.updateSettings({ lastExportDir: savedDir });

    const toastId = toast.loading(i18n.t("export.toasts.buildingPdf"));
    try {
      const printHtml = toPrintHtml(contentHtml, title, { rtl, dateLabel });
      await invoke("export_pdf", { path, html: printHtml });

      const savedName = nameOf(path);
      toast.success(i18n.t("export.toasts.saved", { name: savedName }), {
        id: toastId,
        duration: 12000,
        action: {
          label: i18n.t("export.actions.open"),
          onClick: () => {
            void openPath(path).catch((err) => {
              toast.error(i18n.t("export.toasts.openFailed"), { description: String(err) });
            });
          },
        },
        cancel: {
          label: i18n.t("export.actions.revealInFolder"),
          onClick: () => {
            void revealItemInDir(path).catch((err) => {
              toast.error(i18n.t("export.toasts.revealFailed"), { description: String(err) });
            });
          },
        },
      });
      return true;
    } catch (e) {
      const errText = String(e);
      if (/NO_BROWSER|no chromium|no browser/i.test(errText)) {
        toast.dismiss(toastId);
        return printAnswerViaDialog(contentHtml, title, rtl, dateLabel);
      }
      const isLocked =
        /denied|permission|being used|sharing violation|used by another process|EBUSY|EACCES|EPERM|os error (5|13|32)/i.test(
          errText,
        );
      toast.error(isLocked ? i18n.t("export.toasts.saveLocked") : i18n.t("export.toasts.saveFailed"), {
        id: toastId,
        description: errText,
      });
      return false;
    }
  }

  if (!inTauri) {
    if (format === "docx") {
      toast.info(i18n.t("export.toasts.desktopOnlyWord"));
      return false;
    }
    const content = format === "md" ? rawMarkdown : toText(blocks);
    const mime = format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
    downloadInBrowser(content, fileName, mime);
    toast.success(i18n.t("export.toasts.saved", { name: fileName }));
    return true;
  }

  const dir = state.settings.lastExportDir || (await defaultExportDir());
  const defaultPath = dir ? await join(dir, fileName) : fileName;

  const path = await save({
    title: i18n.t("export.saveDialogTitle", { format: exportFormatLabel(format) }),
    defaultPath,
    filters: [{ name: exportFilterName(format), extensions: [format] }],
  });
  if (!path) return false;

  const savedDir = parentDir(path);
  if (savedDir) state.updateSettings({ lastExportDir: savedDir });

  const toastId = toast.loading(i18n.t("export.toasts.saving"));
  try {
    if (format === "docx") {
      await invoke("export_docx", {
        path,
        blocks,
        title,
        font: state.settings.exportFont.trim() || "B Nazanin",
        size: state.settings.exportFontSize || 14,
        justify: state.settings.exportJustify,
      });
    } else if (format === "txt") {
      await invoke("export_text", { path, text: toText(blocks) });
    } else {
      await invoke("export_text", { path, text: rawMarkdown });
    }

    const savedName = nameOf(path);
    toast.success(i18n.t("export.toasts.saved", { name: savedName }), {
      id: toastId,
      duration: 12000,
      action: {
        label: i18n.t("export.actions.open"),
        onClick: () => {
          void openPath(path).catch((err) => {
            toast.error(i18n.t("export.toasts.openFailed"), { description: String(err) });
          });
        },
      },
      cancel: {
        label: i18n.t("export.actions.revealInFolder"),
        onClick: () => {
          void revealItemInDir(path).catch((err) => {
            toast.error(i18n.t("export.toasts.revealFailed"), { description: String(err) });
          });
        },
      },
    });
    return true;
  } catch (e) {
    const errText = String(e);
    const isLocked =
      /denied|permission|being used|sharing violation|used by another process|EBUSY|EACCES|EPERM|os error (5|13|32)/i.test(
        errText,
      );
    toast.error(isLocked ? i18n.t("export.toasts.saveLocked") : i18n.t("export.toasts.saveFailed"), {
      id: toastId,
      description: errText,
    });
    return false;
  }
}

/** Export a finished assistant answer as Word (.docx), PDF (.pdf), plain text (.txt), or Markdown (.md). */
export async function saveAnswer(
  format: ExportFormat,
  target: { msg: ChatMessage; el?: HTMLElement | null },
): Promise<boolean> {
  const state = useApp.getState();
  const title =
    taskTitleForMessage(target.msg.taskId, target.msg.taskTitle, state.tasks) ||
    i18n.t("chat.assistant.resultTitle");
  return saveDocument(format, {
    title,
    text: target.msg.text,
    el: target.el ?? findAnswerDocElement(target.msg.id),
  });
}

/** Save the newest finished answer in the active chat using the last chosen format. */
export async function saveLatestAnswer(format?: ExportFormat): Promise<boolean> {
  const latest = findLatestFinishedAnswer();
  if (!latest) {
    toast.error(i18n.t("export.toasts.noResult"));
    return false;
  }
  return saveAnswer(format ?? useApp.getState().settings.lastExportFormat, latest);
}
