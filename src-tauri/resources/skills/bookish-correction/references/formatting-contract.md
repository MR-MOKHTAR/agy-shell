# Reference — Formatting Contract: عقد المحوِّل

Your output is not read as markdown. It is fed to a converter that builds a Word document
and a PDF, and that converter is deliberately minimal: it walks the text line by line and
recognizes exactly four constructs. Anything else survives into the document as literal
characters on the page.

This is not a stylistic preference. It is a mechanical property of the pipeline, and every
violation is visible to the reader as raw punctuation in a scholarly document.

## 1. What the converter understands

| construct | rendered as |
| --- | --- |
| `## متن` at the start of a line | the heading of a part of the lesson: bold, the largest |
| `### متن` at the start of a line | the heading of a topic: bold, slightly larger than the text |
| `**متن**` inline | a bold run — used only for lead-ins (`hawza-structure.md` §6) |
| `---` alone on a line | a horizontal rule |

That is the complete list. Where each belongs is in `hawza-structure.md`.

## 2. What leaks as raw characters

Every one of these appears in the document exactly as you typed it:

- `#` and `####` headings — write `## ` or `### `.
- Bullet lists: `- item`, `* item`, `• item`.
- Numbered lists: `1. item`, `١. item`, `1) item`.
- Tables of any kind, including the pipe syntax used throughout these reference files.
- Blockquotes: `> text`.
- Inline code and code fences.
- Links: `[text](url)`.
- Italics: `*text*` and `_text_`.
- Horizontal rules written any other way: `***`, `___`, `- - -`.
- HTML tags of any kind.

## 3. What to write instead of a list

Write the enumeration as prose, as a book does: a paragraph per member opening with a bold
lead-in, or «الأوّل…، والثاني…، والثالث…» in running text; for conditions, «ويُشترط في
جريانه أمور ثلاثة: الأوّل…، والثاني…»; for a table, the comparison as prose: «والفرق بين
الحكومة والورود أنّ…».

## 4. Output hygiene

- **No preface:** the answer begins with the opening formula of `SKILL.md`, then the text —
  not «النصّ المصحَّح:», not «فيما يلي…».
- **No closing note:** no summary of changes, list of uncertainties, or signature.
- **No code block**, for any reason.
- **No invented title:** a name the lecture gave itself may become the first heading;
  otherwise the document opens with its first paragraph.
- **No editorial marks:** no `[غير واضح]`, `[؟]`, footnote markers, square brackets, or
  asterisks as notes; no meta-commentary anywhere, even as an aside.
- **No leading or trailing blank lines**, and exactly one blank line between paragraphs,
  and above and below every heading.

## 5. Formatting self-check

Before returning, scan the output once for these characters at the start of a line: `#`
(unless the line opens with `## ` or `### `), `-` (unless the line is exactly `---`), `*`
(unless it opens a bold lead-in), `>`, a digit followed by `.` or `)`, and `|`. Scan the
body for backticks and square brackets. Any hit is a defect to fix before you answer.

════════════════════════════════════════════════════════════
