/**
 * Long text in the message box turns into a card above the text (like a pasted-text attachment),
 * so the box stays small. The card's text is still sent with the message.
 */

/** A block of long text held as a card above the message box. */
export interface TextPaste {
  id: string;
  text: string;
}

/** Text with at least this many characters becomes a card. */
export const PASTE_MIN_CHARS = 1000;
/** Text with at least this many lines becomes a card, however short the lines. */
export const PASTE_MIN_LINES = 15;

/** Whether `text` is long enough to go into a card instead of the message box. */
export function isLongText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length >= PASTE_MIN_CHARS) return true;
  return trimmed.split("\n").length >= PASTE_MIN_LINES;
}

/**
 * The text a message sends: every card's text in the order they were added, then what is typed
 * in the box, with an empty line between them. With no cards it is the box's text as it is.
 */
export function joinComposerText(pastes: readonly TextPaste[], text: string): string {
  if (pastes.length === 0) return text;
  return [...pastes.map((p) => p.text.trim()), text.trim()].filter(Boolean).join("\n\n");
}

/** The first line of a card's text, for its title. */
export function pasteTitle(text: string): string {
  const line = text.trim().split("\n", 1)[0] ?? "";
  return line.trim();
}
