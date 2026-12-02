// Reads the result (as the user sees and may have edited it) into a neutral model, then renders it
// as plain text, as clipboard HTML (for pasting into Word / Google Docs) or as a printable page.
// The Word file itself is written in Rust from the same model (src-tauri/src/export/docx.rs).

import { isRtl } from "@/lib/rtl"

type DigitScript = "fa" | "ar" | "ascii"

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹"
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩"

/** Detect the numeral style from the exported content itself (never from the UI language). */
function detectDigitScript(text: string): DigitScript {
  if (/[\u06F0-\u06F9]/.test(text)) return "fa"
  if (/[\u0660-\u0669]/.test(text)) return "ar"
  if (/[0-9]/.test(text)) return "ascii"
  if (/[پچژگکی]/.test(text)) return "fa"
  return "ascii"
}

function formatListNumber(n: number, script: DigitScript): string {
  const s = String(n)
  if (script === "fa") return s.replace(/\d/g, (d) => FA_DIGITS[Number(d)])
  if (script === "ar") return s.replace(/\d/g, (d) => AR_DIGITS[Number(d)])
  return s
}

export interface Run {
  text: string
  b?: boolean
  i?: boolean
  u?: boolean
  s?: boolean
  code?: boolean
  sup?: boolean
  sub?: boolean
  href?: string
}
export interface Para {
  kind: "p"
  runs: Run[]
  rtl: boolean
  heading?: number
  marker?: string
  level?: number
  quote?: boolean
  center?: boolean
  tight?: boolean
}
export interface Pre {
  kind: "pre"
  text: string
}
export interface Hr {
  kind: "hr"
}
export interface Table {
  kind: "table"
  rtl: boolean
  header: boolean
  rows: Para[][][]
}
export type Block = Para | Pre | Hr | Table

type Fmt = Omit<Run, "text">
interface Ctx {
  level: number
  quote: boolean
  digits: DigitScript
}

const BULLETS = ["•", "◦", "▪"]
const BLOCK_TAGS = new Set([
  "P", "DIV", "SECTION", "ARTICLE", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "TABLE", "PRE",
  "BLOCKQUOTE", "HR",
])

const isBlock = (n: Node): n is HTMLElement => n.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((n as Element).tagName)

function sameFmt(a: Run, b: Fmt) {
  return (
    !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u && !!a.s === !!b.s && !!a.code === !!b.code &&
    !!a.sup === !!b.sup && !!a.sub === !!b.sub && (a.href ?? "") === (b.href ?? "")
  )
}

function pushRun(runs: Run[], text: string, fmt: Fmt) {
  if (!text) return
  const last = runs[runs.length - 1]
  if (last && sameFmt(last, fmt)) last.text += text
  else runs.push({ text, ...fmt })
}

function collectInline(node: Node, fmt: Fmt, runs: Run[]) {
  if (node.nodeType === Node.TEXT_NODE) {
    pushRun(runs, (node as Text).data.replace(/[ \t\n\r\f]+/g, " "), fmt)
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return
  const el = node as HTMLElement
  const f: Fmt = { ...fmt }
  switch (el.tagName) {
    case "BR":
      pushRun(runs, "\n", fmt)
      return
    case "B":
    case "STRONG":
      f.b = true
      break
    case "I":
    case "EM":
      f.i = true
      break
    case "U":
      f.u = true
      break
    case "S":
    case "DEL":
    case "STRIKE":
      f.s = true
      break
    case "CODE":
      f.code = true
      break
    case "SUP":
      f.sup = true
      break
    case "SUB":
      f.sub = true
      break
    case "A":
      f.href = el.getAttribute("href") ?? ""
      break
    case "SPAN":
    case "FONT": {
      const st = el.style
      if (st.fontWeight === "bold" || Number(st.fontWeight) >= 600) f.b = true
      if (st.fontStyle === "italic") f.i = true
      if (st.textDecoration.includes("underline")) f.u = true
      if (st.textDecoration.includes("line-through")) f.s = true
      break
    }
  }
  el.childNodes.forEach((c) => collectInline(c, f, runs))
}

/** Trim the ends of a paragraph and drop whitespace-only runs at the edges. */
function tidy(runs: Run[]): Run[] {
  const out = runs.map((r) => ({ ...r }))
  while (out.length && !out[0].text.replace(/^[ \n]+/, "")) out.shift()
  while (out.length && !out[out.length - 1].text.replace(/[ \n]+$/, "")) out.pop()
  if (out.length) {
    out[0].text = out[0].text.replace(/^[ \n]+/, "")
    out[out.length - 1].text = out[out.length - 1].text.replace(/[ \n]+$/, "")
  }
  // a space right after a line break is just source formatting
  for (const r of out) r.text = r.text.replace(/\n +/g, "\n")
  return out
}

function dirOf(el: Element | null, text: string): boolean {
  const d = el?.closest("[dir]")?.getAttribute("dir")
  if (d === "rtl") return true
  if (d === "ltr") return false
  return isRtl(text)
}

function makePara(runs: Run[], el: Element | null, ctx: Ctx, extra: Partial<Para> = {}): Para {
  const clean = tidy(runs)
  const text = clean.map((r) => r.text).join("")
  const own = el?.getAttribute("dir")
  const rtl = own === "rtl" ? true : own === "ltr" ? false : text.trim() ? isRtl(text, dirOf(el, text)) : dirOf(el, text)
  const center = !!el && ((el as HTMLElement).style?.textAlign === "center" || el.getAttribute("align") === "center")
  const p: Para = { kind: "p", runs: clean, rtl, ...extra }
  if (ctx.level) p.level = ctx.level
  if (ctx.quote) p.quote = true
  if (center) p.center = true
  return p
}

function hasText(runs: Run[]) {
  return runs.some((r) => r.text.trim())
}

function readBlocks(container: Node, ctx: Ctx, out: Block[]) {
  let runs: Run[] = []
  const flush = () => {
    if (hasText(runs)) out.push(makePara(runs, container as Element, ctx))
    runs = []
  }
  container.childNodes.forEach((child) => {
    if (!isBlock(child)) {
      collectInline(child, {}, runs)
      return
    }
    flush()
    const el = child
    switch (el.tagName) {
      case "H1":
      case "H2":
      case "H3":
      case "H4":
      case "H5":
      case "H6": {
        const r: Run[] = []
        el.childNodes.forEach((c) => collectInline(c, {}, r))
        if (hasText(r)) out.push(makePara(r, el, ctx, { heading: Number(el.tagName[1]) }))
        break
      }
      case "UL":
      case "OL":
        readList(el, ctx, out)
        break
      case "PRE":
        out.push({ kind: "pre", text: (el.textContent ?? "").replace(/\n+$/, "") })
        break
      case "HR":
        out.push({ kind: "hr" })
        break
      case "BLOCKQUOTE":
        readBlocks(el, { ...ctx, quote: true }, out)
        break
      case "TABLE":
        out.push(readTable(el as HTMLTableElement, ctx.digits))
        break
      default: {
        // P, DIV, LI outside a list…
        if (Array.from(el.childNodes).some(isBlock)) readBlocks(el, ctx, out)
        else {
          const r: Run[] = []
          el.childNodes.forEach((c) => collectInline(c, {}, r))
          if (hasText(r)) out.push(makePara(r, el, ctx))
        }
      }
    }
  })
  flush()
}

function readList(list: HTMLElement, ctx: Ctx, out: Block[]) {
  const ordered = list.tagName === "OL"
  let n = Number(list.getAttribute("start") ?? "1") || 1
  const level = ctx.level
  const items = Array.from(list.children).filter((c) => c.tagName === "LI")
  for (const li of items) {
    const rtl = dirOf(li, li.textContent ?? "")
    const marker = ordered ? (rtl ? `${formatListNumber(n, ctx.digits)}.` : `${n}.`) : BULLETS[level % BULLETS.length]
    n++
    let first = true
    let runs: Run[] = []
    const emit = (force = false) => {
      if (hasText(runs) || (force && first)) {
        out.push(makePara(runs, li, { level, quote: ctx.quote, digits: ctx.digits }, { marker: first ? marker : "", tight: true }))
        first = false
      }
      runs = []
    }
    li.childNodes.forEach((child) => {
      if (!isBlock(child)) {
        collectInline(child, {}, runs)
        return
      }
      const el = child
      if (el.tagName === "UL" || el.tagName === "OL") {
        emit(true)
        readList(el, { level: level + 1, quote: ctx.quote, digits: ctx.digits }, out)
      } else if (el.tagName === "P" || el.tagName === "DIV") {
        emit()
        el.childNodes.forEach((c) => collectInline(c, {}, runs))
        emit()
      } else {
        emit(true)
        readBlocks(el, { level: level + 1, quote: ctx.quote, digits: ctx.digits }, out)
      }
    })
    emit(true)
  }
  // normal spacing after the last item of a top-level list
  const last = out[out.length - 1]
  if (level === 0 && last?.kind === "p" && last.tight) last.tight = false
}

function readTable(table: HTMLTableElement, digits: DigitScript): Table {
  const rows: Para[][][] = []
  let header = false
  Array.from(table.rows).forEach((tr, ri) => {
    const cells = Array.from(tr.cells)
    if (ri === 0) header = tr.parentElement?.tagName === "THEAD" || (cells.length > 0 && cells.every((c) => c.tagName === "TH"))
    rows.push(
      cells.map((cell) => {
        const blocks: Block[] = []
        readBlocks(cell, { level: 0, quote: false, digits }, blocks)
        const paras = blocks.map((b): Para =>
          b.kind === "p" ? b : b.kind === "pre" ? { kind: "p", runs: [{ text: b.text, code: true }], rtl: false } : { kind: "p", runs: [], rtl: true },
        )
        if (cell.tagName === "TH") paras.forEach((p) => p.runs.forEach((r) => (r.b = true)))
        paras.forEach((p) => delete p.tight)
        return paras
      }),
    )
  })
  return { kind: "table", rtl: dirOf(table, table.textContent ?? ""), header, rows }
}

export function readDocument(root: HTMLElement): Block[] {
  const out: Block[] = []
  readBlocks(root, { level: 0, quote: false, digits: detectDigitScript(root.textContent ?? "") }, out)
  return out
}

// ---------- renderers ----------

const paraText = (p: Para) => p.runs.map((r) => r.text).join("")

export function toText(blocks: Block[]): string {
  const parts: string[] = []
  let prevItem = false
  blocks.forEach((b, i) => {
    let chunk: string
    let item = false
    if (b.kind === "table") {
      chunk = b.rows.map((row) => row.map((cell) => cell.map(paraText).join(" ").replace(/\n/g, " ")).join(" | ")).join("\n")
    } else if (b.kind === "hr") chunk = "—".repeat(10)
    else if (b.kind === "pre") chunk = b.text
    else {
      item = !!b.marker || (b.level ?? 0) > 0
      const pad = "  ".repeat(b.level ?? 0)
      const text = paraText(b).replace(/ /g, " ")
      chunk = pad + (b.marker ? `${b.marker} ` : "") + text.replace(/\n/g, `\n${pad}`)
    }
    if (i) parts.push(item && prevItem ? "\n" : "\n\n")
    parts.push(chunk)
    prevItem = item
  })
  return parts.join("").replace(/^\n+|\n+$/g, "")
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function runsHtml(runs: Run[]): string {
  return runs
    .map((r) => {
      let h = esc(r.text).replace(/\n/g, "<br>")
      if (r.code) h = `<code style="font-family:Consolas,monospace">${h}</code>`
      if (r.b) h = `<b>${h}</b>`
      if (r.i) h = `<i>${h}</i>`
      if (r.u) h = `<u>${h}</u>`
      if (r.s) h = `<s>${h}</s>`
      if (r.sup) h = `<sup>${h}</sup>`
      if (r.sub) h = `<sub>${h}</sub>`
      if (r.href) h = `<a href="${esc(r.href)}">${h}</a>`
      return h
    })
    .join("")
}

function paraHtml(p: Para, font: string): string {
  const dir = p.rtl ? "rtl" : "ltr"
  const side = p.rtl ? "right" : "left"
  let style = `font-family:'${font}','Vazirmatn',Tahoma,sans-serif;margin:0 0 ${p.tight ? "2pt" : "6pt"} 0;`
  const level = (p.level ?? 0) + (p.quote ? 1 : 0) + (p.marker ? 1 : 0)
  if (level) style += `margin-${side}:${level * 18}pt;`
  if (p.marker) style += `text-indent:-18pt;`
  if (p.center) style += "text-align:center;"
  const tag = p.heading ? `h${Math.min(p.heading, 6)}` : "p"
  const marker = p.marker ? `${esc(p.marker)}&nbsp;&nbsp;` : ""
  return `<${tag} dir="${dir}" style="${style}">${marker}${runsHtml(p.runs)}</${tag}>`
}

/** HTML for the clipboard: pastes into Word / Google Docs with formatting, direction and font. */
export function toClipboardHtml(blocks: Block[], font: string): string {
  const parts = blocks.map((b) => {
    if (b.kind === "hr") return "<hr>"
    if (b.kind === "pre") return `<pre dir="ltr" style="font-family:Consolas,monospace">${esc(b.text)}</pre>`
    if (b.kind === "p") return paraHtml(b, font)
    const rows = b.rows
      .map(
        (row, ri) =>
          "<tr>" +
          row
            .map((cell) => {
              const tag = b.header && ri === 0 ? "th" : "td"
              const bg = tag === "th" ? "background:#E8EAF0;" : ""
              return `<${tag} style="border:1px solid #999;padding:4px 6px;${bg}">${cell.map((p) => paraHtml(p, font)).join("")}</${tag}>`
            })
            .join("") +
          "</tr>",
      )
      .join("")
    return `<table dir="${b.rtl ? "rtl" : "ltr"}" style="border-collapse:collapse">${rows}</table>`
  })
  return `<html><body>${parts.join("\n")}</body></html>`
}

export interface PrintHtmlOptions {
  /** Content direction (true = RTL, false = LTR); inferred from content if omitted. */
  rtl?: boolean
  /** HTML lang attribute; inferred from content if omitted. */
  lang?: string
  /** Optional formatted date shown in the small page header (in the active UI language). */
  dateLabel?: string
  /** Optional font/@page CSS to inline directly instead of leaving the /*AGY_FONTS*\/ placeholder. */
  fontsCss?: string
}

function inferPrintLang(plain: string, rtl: boolean): string {
  if (!rtl) return "en"
  if (/[پچژگکی\u06F0-\u06F9]/.test(plain)) return "fa"
  if (/[يةك\u0660-\u0669]/.test(plain)) return "ar"
  return "fa"
}

/** A standalone page for printing to PDF (fonts are embedded by Rust at /*AGY_FONTS*\/ or inlined via opts.fontsCss). */
export function toPrintHtml(contentHtml: string, title: string, opts: PrintHtmlOptions = {}): string {
  const plain = contentHtml.replace(/<[^>]+>/g, " ")
  const rtl = opts.rtl ?? isRtl(plain)
  const dir = rtl ? "rtl" : "ltr"
  const lang = opts.lang || inferPrintLang(plain, rtl)
  const fontsBlock = opts.fontsCss ?? "/*AGY_FONTS*/"
  const header =
    title || opts.dateLabel
      ? `<header class="doc-header"><span class="doc-title" dir="auto">${esc(title)}</span>${
          opts.dateLabel ? `<span class="doc-date" dir="auto">${esc(opts.dateLabel)}</span>` : ""
        }</header>`
      : ""
  return `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
${fontsBlock}
body{font-family:'Vazirmatn','Vazirmatn Variable',Tahoma,sans-serif;font-size:12pt;line-height:1.95;color:#111;margin:0;overflow-wrap:anywhere;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.doc-header{display:flex;justify-content:space-between;align-items:baseline;gap:12pt;margin:0 0 14pt;padding:0 0 6pt;border-bottom:1px solid #d4d8e0;font-size:9.5pt;color:#555}
.doc-title{font-weight:700;color:#1f3a68}
.doc-date{font-variant-numeric:tabular-nums;white-space:nowrap}
p{margin:0 0 .65em}
h1,h2,h3,h4,h5,h6{color:#1f3a68;line-height:1.5;margin:1em 0 .4em;break-after:avoid}
h1{font-size:18pt}h2{font-size:16pt}h3{font-size:14pt}h4,h5,h6{font-size:12.5pt}
ul,ol{margin:.2em 0 .8em;padding-inline-start:1.6em}li{margin:.15em 0}li>p{margin:0}
ol[dir=rtl],[dir=rtl]>ol:not([dir=ltr]){list-style-type:persian}
html[lang="ar"] ol[dir=rtl],html[lang="ar"] [dir=rtl]>ol:not([dir=ltr]){list-style-type:arabic-indic}
table{border-collapse:collapse;width:100%;margin:.5em 0 1em;font-size:11pt;break-inside:auto}
tr{break-inside:avoid}
th,td{border:1px solid #999;padding:4px 8px;vertical-align:top;text-align:start}
th{background:#e8eaf0}
pre{direction:ltr;text-align:left;background:#f4f4f5;padding:8px 10px;border-radius:4px;white-space:pre-wrap;font-family:Consolas,'DejaVu Sans Mono',monospace;font-size:9.5pt;line-height:1.5}
code{font-family:Consolas,'DejaVu Sans Mono',monospace;font-size:.9em;background:#f4f4f5;padding:0 3px;border-radius:3px}
pre code{background:none;padding:0}
blockquote{margin:.5em 0 .9em;padding:.1em 1em;border-inline-start:3px solid #ccd;color:#444}
hr{border:0;border-top:1px solid #bbb;margin:1em 0}
a{color:#1f5bb8}
</style></head><body>${header}<main>${contentHtml}</main></body></html>`
}
