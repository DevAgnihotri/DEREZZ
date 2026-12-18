/**
 * Founder text starts with a capital letter. Pure, so `node --test` can run it.
 */

// A lowercase letter at the start of the text or of a line, after any spaces on that line.
const LINE_START = /(^|\n)([^\S\n]*)(\p{Ll})/gu;

/**
 * The first letter of the text, and of each line (lists are one item per line), as a
 * capital. Nothing else changes, and never the length: a letter whose capital is longer
 * ("ß" → "SS") is left as typed, so a caret position stays valid.
 */
export function capitalized(text: string): string {
  return text.replace(LINE_START, (_, start: string, space: string, letter: string) => {
    const upper = letter.toLocaleUpperCase();
    return start + space + (upper.length === letter.length ? upper : letter);
  });
}

type TextField = { value: string; selectionStart: number | null; selectionEnd: number | null; setSelectionRange(start: number, end: number): void };

/**
 * Capitalise a field in place and return its new value. Writing the field before the
 * page's state means React finds nothing to change, so the caret stays where it was.
 */
export function capitalizeField(field: TextField): string {
  const next = capitalized(field.value);
  if (next !== field.value) {
    const { selectionStart: start, selectionEnd: end } = field;
    field.value = next;
    if (start !== null && end !== null) field.setSelectionRange(start, end);
  }
  return next;
}
