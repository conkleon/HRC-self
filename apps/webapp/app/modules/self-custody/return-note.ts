/**
 * Self-Service Return Note
 *
 * The optional note a volunteer leaves when returning an item or kit on a
 * self-service page ("the front brake is loose"). It is posted as `note` with
 * any return, quoted under the "returned the item" note on each asset, and
 * included in the managers' alert email.
 *
 * Kept free of server imports so the return forms can share the length limit.
 *
 * @see {@link file://./custody.server.ts}
 * @see {@link file://./kit-custody.server.ts}
 * @see {@link file://./quantity.server.ts}
 * @see {@link file://./../../components/self-custody/self-custody-steps.tsx} ReturnNoteField
 */
import { z } from "zod";

import { stripMarkdocDelimiters } from "~/utils/markdoc-sanitize";

/** Longest note a volunteer can leave on a return. */
export const MAX_RETURN_NOTE_LENGTH = 500;

/**
 * The `note` field of a return. A blank note is no note: it parses to
 * `undefined`, so the asset note and the email carry nothing extra.
 */
export const ReturnNoteSchema = z.object({
  note: z
    .string()
    .trim()
    .max(MAX_RETURN_NOTE_LENGTH, "validation.selfCustody.returnNoteTooLong")
    .optional()
    .transform((value) => value || undefined),
});

/**
 * Formats a volunteer's note to follow the system note of a return: a blank
 * line, then the note as a Markdown quote, one `> ` per line so a multi-line
 * note stays inside the quote. Markdoc delimiters are stripped because the
 * text is the volunteer's, spliced into note content.
 *
 * @param note - The volunteer's note, already trimmed; undefined for none
 * @returns The text to append to the note content, or "" when there is no note
 */
export function returnNoteSuffix(note: string | undefined): string {
  const text = stripMarkdocDelimiters(note);
  if (!text) return "";
  const quoted = text
    .split(/\r?\n/)
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");
  return `\n\n${quoted}`;
}
