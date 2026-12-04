/**
 * Smart text chunking, multilingual word counting, and PDF page-range planning
 * for long documents (including 500+ page books).
 */

const CJK_CHAR_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/g;

/**
 * Count words in Persian, Arabic, Latin, and CJK text.
 * Space-delimited scripts split on whitespace; CJK characters count as ~0.5 words each.
 */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;

  const cjkMatches = trimmed.match(CJK_CHAR_RE);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;

  const withoutCjk = cjkCount > 0 ? trimmed.replace(CJK_CHAR_RE, " ").trim() : trimmed;
  const spacedTokens = withoutCjk ? withoutCjk.split(/\s+/).filter(Boolean).length : 0;

  return spacedTokens + Math.ceil(cjkCount / 2);
}

/**
 * Extract roughly the last `maxWords` words from `text` without cutting inside a word.
 * Used to pass continuity context to subsequent chunks of a multi-part document.
 */
export function lastWords(text: string, maxWords = 120): string {
  const clean = text.trim();
  if (!clean || maxWords <= 0) return "";
  if (countWords(clean) <= maxWords) return clean;

  // For space-separated scripts, slice from the end by whitespace tokens.
  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    if (tokens.length <= maxWords) return clean;
    return tokens.slice(tokens.length - maxWords).join(" ");
  }

  // Fallback for spaceless CJK text (~2 chars per word).
  const approxChars = maxWords * 2;
  return clean.slice(Math.max(0, clean.length - approxChars)).trim();
}

const MD_HEADING_RE = /^#{1,6}\s+\S/;
const NAMED_HEADING_RE =
  /^(?:chapter|section|part|appendix|book|volume|lesson|unit|فصل|بخش|گفتار|درس|باب|مبحث|جلد|پیوست|مقدمه|خاتمه|نتیجه‌گیری|الفصل|الباب|المبحث|الدرس|القسم|تمهيد|مقدمة|خاتمة)\b/i;
const SENTENCE_END_PUNCT_RE = /[.!?؟।،,;:]$/;

function looksLikeHeading(block: string): boolean {
  if (block.includes("\n")) return false;
  const line = block.trim();
  if (!line || line.length > 120) return false;
  if (MD_HEADING_RE.test(line)) return true;
  if (NAMED_HEADING_RE.test(line)) return true;
  if (line.length <= 72 && countWords(line) <= 10 && !SENTENCE_END_PUNCT_RE.test(line)) {
    return true;
  }
  return false;
}

/**
 * Split a long paragraph at sentence boundaries (`.`, `!`, `?`, `؟`, `।`, `。`, `！`, `？`,
 * plus optional closing quotes/brackets), never splitting inside a word.
 */
function splitIntoSentences(text: string): string[] {
  const sentences: string[] = [];
  const boundaryRe = /([.!?؟।。！？]+["'”’»)\]}›）】》]*)(?:\s+|$)/g;
  let start = 0;
  let match: RegExpExecArray | null;

  while ((match = boundaryRe.exec(text)) !== null) {
    const end = match.index + match[1].length;
    const part = text.slice(start, end).trim();
    if (part) sentences.push(part);
    start = match.index + match[0].length;
  }

  if (start < text.length) {
    const tail = text.slice(start).trim();
    if (tail) sentences.push(tail);
  }

  return sentences.length > 0 ? sentences : [text.trim()];
}

/** Hard fallback for a single giant sentence with no punctuation: split on newlines or whitespace. */
function splitGiantSegment(segment: string, maxWords: number): string[] {
  if (countWords(segment) <= maxWords) return [segment];

  // Try splitting on single line breaks first.
  const lines = segment
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 1) {
    const grouped: string[] = [];
    let buf: string[] = [];
    let words = 0;
    for (const line of lines) {
      const w = countWords(line);
      if (w > maxWords) {
        if (buf.length) {
          grouped.push(buf.join("\n"));
          buf = [];
          words = 0;
        }
        grouped.push(...splitByWhitespace(line, maxWords));
        continue;
      }
      if (buf.length > 0 && words + w > maxWords) {
        grouped.push(buf.join("\n"));
        buf = [line];
        words = w;
      } else {
        buf.push(line);
        words += w;
      }
    }
    if (buf.length) grouped.push(buf.join("\n"));
    return grouped;
  }

  return splitByWhitespace(segment, maxWords);
}

function splitByWhitespace(text: string, maxWords: number): string[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const out: string[] = [];
    let buf: string[] = [];
    let words = 0;
    for (const tok of tokens) {
      const w = Math.max(1, countWords(tok));
      if (buf.length > 0 && words + w > maxWords) {
        out.push(buf.join(" "));
        buf = [tok];
        words = w;
      } else {
        buf.push(tok);
        words += w;
      }
    }
    if (buf.length) out.push(buf.join(" "));
    return out;
  }

  // Pure spaceless CJK fallback: slice by ~2 chars per word.
  const step = Math.max(40, maxWords * 2);
  const out: string[] = [];
  for (let i = 0; i < text.length; i += step) {
    const slice = text.slice(i, i + step).trim();
    if (slice) out.push(slice);
  }
  return out;
}

/** Break an oversized paragraph (> 1.5 * target) into sentence-bounded chunks near `target`. */
function breakLongParagraph(para: string, target: number): string[] {
  const rawSentences = splitIntoSentences(para);
  const atomic: string[] = [];
  for (const s of rawSentences) {
    if (countWords(s) > target * 1.2) {
      atomic.push(...splitGiantSegment(s, target));
    } else {
      atomic.push(s);
    }
  }

  const out: string[] = [];
  let buf: string[] = [];
  let words = 0;

  for (const s of atomic) {
    const w = countWords(s);
    if (buf.length > 0 && words + w > target * 1.05 && words >= target * 0.5) {
      out.push(buf.join(" "));
      buf = [s];
      words = w;
    } else {
      buf.push(s);
      words += w;
    }
  }
  if (buf.length) out.push(buf.join(" "));
  return out;
}

interface TextUnit {
  text: string;
  words: number;
  isHeading: boolean;
}

function sumUnitWords(units: TextUnit[]): number {
  let total = 0;
  for (const u of units) total += u.words;
  return total;
}

/**
 * Split `text` into well-proportioned chunks near `targetWords`:
 * - Prefers Markdown/section headings, then blank-line paragraph breaks, then sentence ends.
 * - Never splits inside a word and never drops or duplicates text.
 * - Avoids a tiny final chunk (< 35% of target) by merging into the previous chunk (if <= 135%)
 *   or rebalancing the final two chunks.
 */
export function splitTextSmart(text: string, targetWords: number): string[] {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];

  const target = Math.max(50, Math.round(Number.isFinite(targetWords) ? targetWords : 4000));
  if (countWords(normalized) <= target) return [normalized];

  // 1. Split into blank-line paragraphs; peel off leading Markdown heading lines when attached.
  const rawParagraphs = normalized
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const blocks: string[] = [];
  for (const para of rawParagraphs) {
    const nl = para.indexOf("\n");
    if (nl > 0) {
      const firstLine = para.slice(0, nl).trim();
      const rest = para.slice(nl + 1).trim();
      if (MD_HEADING_RE.test(firstLine) && rest) {
        blocks.push(firstLine, rest);
        continue;
      }
    }
    blocks.push(para);
  }

  // 2. Break any single paragraph longer than 1.5 * target at sentence boundaries.
  const units: TextUnit[] = [];
  for (const block of blocks) {
    const w = countWords(block);
    if (w > target * 1.5) {
      for (const piece of breakLongParagraph(block, target)) {
        units.push({ text: piece, words: countWords(piece), isHeading: false });
      }
    } else {
      units.push({ text: block, words: w, isHeading: looksLikeHeading(block) });
    }
  }

  // 3. Accumulate units into chunks near `target`.
  const chunks: TextUnit[][] = [];
  let cur: TextUnit[] = [];
  let curWords = 0;

  const flushCur = () => {
    if (cur.length > 0) {
      chunks.push(cur);
      cur = [];
      curWords = 0;
    }
  };

  for (const u of units) {
    if (cur.length === 0) {
      cur.push(u);
      curWords = u.words;
      continue;
    }

    // Prefer starting a fresh chunk right before a heading once we are reasonably near target.
    if (u.isHeading && curWords >= target * 0.6) {
      flushCur();
      cur.push(u);
      curWords = u.words;
      continue;
    }

    if (curWords + u.words <= target) {
      cur.push(u);
      curWords += u.words;
      continue;
    }

    // Allow mild overshoot when current chunk is still small.
    if (curWords < target * 0.75 && curWords + u.words <= target * 1.25) {
      cur.push(u);
      curWords += u.words;
      continue;
    }

    // Avoid leaving a heading stranded as the very last unit of the previous chunk.
    if (cur.length > 1 && cur[cur.length - 1].isHeading) {
      const trailingHeading = cur.pop()!;
      flushCur();
      cur.push(trailingHeading, u);
      curWords = trailingHeading.words + u.words;
    } else {
      flushCur();
      cur.push(u);
      curWords = u.words;
    }
  }
  flushCur();

  // 4. Avoid a tiny last chunk (< 35% of target).
  while (chunks.length >= 2) {
    const last = chunks[chunks.length - 1];
    const prev = chunks[chunks.length - 2];
    const lastW = sumUnitWords(last);
    const prevW = sumUnitWords(prev);

    if (lastW >= target * 0.35) break;

    if (prevW + lastW <= target * 1.35) {
      chunks[chunks.length - 2] = [...prev, ...last];
      chunks.pop();
      continue;
    }

    // Rebalance the last two chunks near their midpoint.
    const combined = [...prev, ...last];
    const totalW = prevW + lastW;
    const half = totalW / 2;

    if (combined.length >= 2) {
      let bestIdx = 1;
      let bestScore = Infinity;
      let leftW = 0;

      for (let i = 1; i < combined.length; i++) {
        leftW += combined[i - 1].words;
        const rightW = totalW - leftW;
        // Prefer splitting right before a heading and avoid dangling headings at the end.
        let penalty = Math.abs(leftW - half);
        if (combined[i].isHeading) penalty *= 0.8;
        if (combined[i - 1].isHeading && i > 1) penalty += target * 0.25;
        if (leftW < target * 0.35 || rightW < target * 0.35) penalty += target;
        if (penalty < bestScore) {
          bestScore = penalty;
          bestIdx = i;
        }
      }

      const nextLeft = combined.slice(0, bestIdx);
      const nextRight = combined.slice(bestIdx);
      if (sumUnitWords(nextRight) > lastW) {
        chunks[chunks.length - 2] = nextLeft;
        chunks[chunks.length - 1] = nextRight;
      }
      break;
    }

    // Single combined unit fallback: split by sentences near half.
    const joined = combined.map((u) => u.text).join("\n\n");
    const splitPieces = breakLongParagraph(joined, Math.max(50, Math.round(half)));
    if (splitPieces.length >= 2) {
      const mid = Math.ceil(splitPieces.length / 2);
      const leftText = splitPieces.slice(0, mid).join("\n\n");
      const rightText = splitPieces.slice(mid).join("\n\n");
      chunks[chunks.length - 2] = [{ text: leftText, words: countWords(leftText), isHeading: false }];
      chunks[chunks.length - 1] = [{ text: rightText, words: countWords(rightText), isHeading: false }];
    }
    break;
  }

  return chunks.map((unitsInChunk) => unitsInChunk.map((u) => u.text).join("\n\n"));
}

/**
 * Plan 1-based inclusive PDF page ranges `[start, end]` for chunked translation.
 * Clamps pages-per-chunk to `[2, 40]` and avoids a tiny trailing range (< 35%).
 */
export function planPdfRanges(
  pages: number,
  wordsPerPage: number | null,
  targetWords: number,
): [number, number][] {
  if (!Number.isFinite(pages) || pages <= 0) return [];
  const totalPages = Math.floor(pages);
  const wpp = wordsPerPage && wordsPerPage > 0 ? wordsPerPage : 300;
  const target = Math.max(50, Number.isFinite(targetWords) ? targetWords : 4000);
  const pagesPerChunk = Math.max(2, Math.min(40, Math.round(target / wpp)));

  if (totalPages <= pagesPerChunk) {
    return [[1, totalPages]];
  }

  const ranges: [number, number][] = [];
  for (let start = 1; start <= totalPages; start += pagesPerChunk) {
    const end = Math.min(totalPages, start + pagesPerChunk - 1);
    ranges.push([start, end]);
  }

  if (ranges.length >= 2) {
    const last = ranges[ranges.length - 1];
    const prev = ranges[ranges.length - 2];
    const lastLen = last[1] - last[0] + 1;
    const prevLen = prev[1] - prev[0] + 1;

    if (lastLen < pagesPerChunk * 0.35) {
      const maxMerged = Math.min(40, Math.round(pagesPerChunk * 1.35));
      if (prevLen + lastLen <= maxMerged) {
        prev[1] = last[1];
        ranges.pop();
      } else {
        const combinedLen = prevLen + lastLen;
        const firstHalf = Math.ceil(combinedLen / 2);
        prev[1] = prev[0] + firstHalf - 1;
        last[0] = prev[1] + 1;
      }
    }
  }

  return ranges;
}
