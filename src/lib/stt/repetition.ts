// Ported from the speech bot (src/services/sttRepetition.ts). Keep the two in step.
/**
 * Repetition loops in speech-to-text output.
 *
 * A model that loses its place in the audio can fall into a degenerate loop:
 * one word, phrase or paragraph written out again and again, until it stops on
 * its own or runs into the output ceiling. Lite models do it often enough on
 * chunked lessons to matter. Over three days of the debug log (2026-10-01 to
 * 03), about 2% of Lite chunk transcripts were loops that had been accepted as
 * complete and delivered: one 10-minute chunk came back as 159,306 characters,
 * a five-word phrase written 2,566 times, and another was «يعني،» 18,400 times.
 * Another 65 attempts looped all the way to the 65k-token ceiling, about 140
 * seconds each, before anything noticed.
 *
 * Nothing in Google's answer flags it: the finish reason is a normal STOP (or
 * MAX_TOKENS, indistinguishable from a genuinely long transcript), so the text
 * itself has to be read.
 *
 * Detection works on words. Each run of four normalised words remembers where
 * it last occurred; inside a loop, nearly every one recurs exactly one cycle
 * earlier. A stretch where they all recur close behind is a copy, and its length
 * against the distance it copies from says how many times the cycle went round.
 * Normalising first (punctuation, diacritics, ی/ي, ک/ك, ZWNJ) keeps a loop whose
 * copies differ only in a comma or a hamza from slipping through.
 *
 * Speech repeats itself too, so a repeat has to clear two bars. To count at
 * all, its cycle must go round at least three times over a copied stretch of
 * real length; a language lesson that plays its dialogue twice, «لا لا لا», a
 * stutter, never get that far. To count as a MALFUNCTION, it must also go round
 * seven times or more, or repeat a unit of twenty words or more. That second
 * bar is what spares the repeats a lesson really contains: a teacher dictating
 * a short sentence three or four times («واکتبوا: ...»), an audience answering
 * a salawat five or six times, a speaker restarting a phrase while correcting
 * himself. Calibrated on the same three days: every loop a reader would call
 * one was caught, and of the 1,954 whole-file Flash transcripts only the few
 * that really looped were touched — the fast talkers at 20-30 characters a
 * second were not. Once one malfunction is found, the shorter repeats in the
 * same output are collapsed with it: the model has shown it is going round.
 *
 * A second failure looks different: the model jumps back and transcribes a
 * long stretch of the audio again, once or twice, so no short cycle goes round
 * but the transcript comes out two to four times too long. Those transcripts
 * were the "fast talkers" of the debug log — 20-33 characters per second, with
 * 56-72% of their eight-word phrases already written earlier in the same text.
 * Neither number alone separates them from real speech: a Hawza teacher who
 * reads the text and then repeats each phrase while explaining it reaches 30%+
 * duplicated phrases at a normal pace, and a genuinely fast speaker reaches 17-20
 * characters a second with almost none. Together they do; see
 * isRestartRepetition.
 */

/** Words per comparison unit. Long enough that common phrases rarely recur by chance. */
const NGRAM = 4;

/**
 * Longest cycle, in words, the detector looks for. A paragraph-sized loop is
 * the longest seen in practice (~100 words); anything beyond this is far more
 * likely a speaker returning to an earlier passage than a model going round.
 */
const MAX_PERIOD_WORDS = 400;

/**
 * Positions without a close repeat tolerated inside one loop. A model rarely
 * copies itself perfectly — it changes a word, drops a particle — and each
 * change breaks the four-word chain for up to four positions.
 */
const MAX_GAP = 4;

/** Times a cycle must occur, the first one included, to count as a repeat at all. */
export const LOOP_MIN_OCCURRENCES = 3;

/**
 * Words the redundant copies must cover between them. Keeps a short phrase said
 * three times, or one word said over and over for a few seconds, out of it.
 */
export const LOOP_MIN_REPEATED_WORDS = 24;

/** A repeat going round this often is a malfunction whatever its length. */
export const LOOP_MALFUNCTION_OCCURRENCES = 7;

/**
 * A repeat whose unit is at least this many words is a malfunction even at
 * three occurrences: people re-say a phrase, not a paragraph.
 */
export const LOOP_MALFUNCTION_PERIOD_WORDS = 20;

/**
 * Words allowed after a loop for it to still count as the end of the output. A
 * model that stops while looping often closes with a short formula, which is
 * not a recovery.
 */
export const LOOP_END_SLACK_WORDS = 20;

/** Phrase length for the restart check: long enough that real speech rarely repeats one by chance. */
const RESTART_NGRAM = 8;

/**
 * Transcript density (script-weighted characters per audio second) from which a
 * heavily self-duplicating transcript is a restart rather than a fast speaker.
 * Real speech in the log ran up to ~15, with a few fast talkers at 17-20 whose
 * phrases did not repeat.
 */
export const RESTART_MIN_CHARS_PER_SEC = 16;

/** Share of eight-word phrases already written earlier in the transcript. */
export const RESTART_MIN_DUPLICATE_SHARE = 0.3;

export interface RepetitionLoop {
  /** Character offset where the redundant copies begin (the second occurrence). */
  start: number;
  /** Character offset just past the last redundant word. */
  end: number;
  /** Words in one cycle of the loop. */
  periodWords: number;
  /** Occurrences of the cycle, the first included, rounded to one decimal. */
  occurrences: number;
  /** Words removed when the loop is collapsed to a single occurrence. */
  repeatedWords: number;
}

export interface RepetitionAssessment {
  loops: RepetitionLoop[];
  /** The text with every loop collapsed to its first occurrence. */
  collapsed: string;
  /**
   * True when the output ends inside a loop: the model never came back to the
   * audio, so whatever followed the point where it got stuck is missing.
   */
  endsInLoop: boolean;
}

interface Token {
  start: number;
  end: number;
  norm: string;
}

const ARABIC_SCRIPT_FOLD: Record<string, string> = {
  "ي": "ی",
  "ى": "ی",
  "ئ": "ی",
  "ك": "ک",
  "ة": "ه",
  "أ": "ا",
  "إ": "ا",
  "آ": "ا",
  "ٱ": "ا",
  "ؤ": "و",
};

/**
 * The comparison form of a word: case, punctuation, diacritics, tatweel and
 * zero-width joiners dropped, the letters Arabic and Persian spell differently
 * folded together. Digits are kept, so «۱۲» and «12» still differ, which only
 * makes the detector more conservative.
 */
export function normalizeLoopWord(word: string): string {
  const stripped = word
    .toLowerCase()
    .replace(/ـ/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
  let out = "";
  for (const ch of stripped) out += ARABIC_SCRIPT_FOLD[ch] ?? ch;
  return out;
}

/**
 * Words of `text` with their offsets. A token that is all punctuation keeps its
 * raw form: one loop in the log was «(» written 28,000 times, which a detector
 * that dropped punctuation could not see.
 */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const m of text.matchAll(/\S+/g)) {
    const start = m.index ?? 0;
    tokens.push({
      start,
      end: start + m[0].length,
      norm: normalizeLoopWord(m[0]) || m[0],
    });
  }
  return tokens;
}

/**
 * Every loop in `text`, in order. Empty when the text has none — the
 * overwhelmingly common case, which costs one pass over its words — and also
 * when its only repeats are the kind speech makes (see the header).
 */
export function findRepetitionLoops(text: string): RepetitionLoop[] {
  return findLoopsInTokens(tokenize(text)).loops;
}

function isMalfunction(loop: RepetitionLoop): boolean {
  return (
    loop.occurrences >= LOOP_MALFUNCTION_OCCURRENCES ||
    loop.periodWords >= LOOP_MALFUNCTION_PERIOD_WORDS
  );
}

function findLoopsInTokens(tokens: Token[]): {
  loops: RepetitionLoop[];
  lastLoopEndToken: number;
} {
  const repeats: RepetitionLoop[] = [];
  let lastRepeatEndToken = -1;
  const none = { loops: [] as RepetitionLoop[], lastLoopEndToken: -1 };
  const count = tokens.length - NGRAM + 1;
  if (count <= 0 || tokens.length < NGRAM + LOOP_MIN_REPEATED_WORDS) {
    return none;
  }

  // distance[i]: how far back the n-gram starting at word i last occurred, if
  // that was within one possible cycle; 0 otherwise.
  const distance = new Int32Array(count);
  const lastSeen = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    let key = tokens[i]!.norm;
    for (let k = 1; k < NGRAM; k++) key += "\u0001" + tokens[i + k]!.norm;
    const previous = lastSeen.get(key);
    if (previous !== undefined && i - previous <= MAX_PERIOD_WORDS) {
      distance[i] = i - previous;
    }
    lastSeen.set(key, i);
  }

  let i = 0;
  while (i < count) {
    if (distance[i] === 0) {
      i++;
      continue;
    }
    const first = i;
    let last = i;
    let gap = 0;
    for (let j = i + 1; j < count; j++) {
      if (distance[j]! > 0) {
        last = j;
        gap = 0;
      } else if (++gap > MAX_GAP) {
        break;
      }
    }

    const distances: number[] = [];
    for (let k = first; k <= last; k++) {
      if (distance[k]! > 0) distances.push(distance[k]!);
    }
    distances.sort((a, b) => a - b);
    const period = distances[distances.length >> 1]!;
    // The copied stretch runs from the first word whose n-gram recurs to the
    // last word of the last recurring n-gram.
    const repeatedWords = last + NGRAM - first;
    const occurrences = 1 + repeatedWords / period;

    if (
      occurrences >= LOOP_MIN_OCCURRENCES &&
      repeatedWords >= LOOP_MIN_REPEATED_WORDS
    ) {
      const endToken = last + NGRAM - 1;
      repeats.push({
        start: tokens[first]!.start,
        end: tokens[endToken]!.end,
        periodWords: period,
        occurrences: Math.round(occurrences * 10) / 10,
        repeatedWords,
      });
      lastRepeatEndToken = endToken;
    }
    i = last + 1;
  }

  if (!repeats.some(isMalfunction)) return none;
  return { loops: repeats, lastLoopEndToken: lastRepeatEndToken };
}

/**
 * Removes the redundant copies of every loop, keeping its first occurrence and
 * whatever the model wrote after it.
 */
export function collapseRepetitionLoops(
  text: string,
  loops: readonly RepetitionLoop[],
): string {
  if (loops.length === 0) return text;
  let out = "";
  let cursor = 0;
  for (const loop of loops) {
    out += text.slice(cursor, loop.start);
    cursor = loop.end;
  }
  out += text.slice(cursor);
  return out.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").trim();
}

/**
 * Share of the eight-word phrases in `text` that already occurred earlier in
 * it, at any distance. 0 for a text too short to say.
 */
export function duplicatePhraseShare(text: string): number {
  const tokens = tokenize(text);
  const count = tokens.length - RESTART_NGRAM + 1;
  if (count < 100) return 0;
  const seen = new Set<string>();
  let duplicated = 0;
  for (let i = 0; i < count; i++) {
    let key = tokens[i]!.norm;
    for (let k = 1; k < RESTART_NGRAM; k++) key += "\u0001" + tokens[i + k]!.norm;
    if (seen.has(key)) duplicated++;
    else seen.add(key);
  }
  return duplicated / count;
}

/**
 * True for a transcript that went back over the audio and wrote long stretches
 * of it again: far too long for its duration AND made up largely of phrases it
 * had already written. `charsPerSecond` is the caller's script-weighted density
 * (computeSttCharsPerSecond), so both checks measure the same text.
 */
export function isRestartRepetition(text: string, charsPerSecond: number): boolean {
  return (
    charsPerSecond >= RESTART_MIN_CHARS_PER_SEC &&
    duplicatePhraseShare(text) >= RESTART_MIN_DUPLICATE_SHARE
  );
}

/** Finds, collapses and characterises the loops in one transcript. */
export function assessRepetition(text: string): RepetitionAssessment {
  const tokens = tokenize(text);
  const { loops, lastLoopEndToken } = findLoopsInTokens(tokens);
  if (loops.length === 0) {
    return { loops, collapsed: text, endsInLoop: false };
  }
  const wordsAfterLastLoop = tokens.length - 1 - lastLoopEndToken;
  return {
    loops,
    collapsed: collapseRepetitionLoops(text, loops),
    endsInLoop: wordsAfterLastLoop <= LOOP_END_SLACK_WORDS,
  };
}
