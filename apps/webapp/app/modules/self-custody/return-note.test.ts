/**
 * Tests for the note a volunteer leaves on a self-service return: what the
 * form field accepts, and how it is quoted under the return note.
 *
 * @see {@link file://./return-note.ts}
 */
import { describe, expect, it } from "vitest";

import {
  MAX_RETURN_NOTE_LENGTH,
  ReturnNoteSchema,
  returnNoteSuffix,
} from "./return-note";

describe("ReturnNoteSchema", () => {
  it("treats a missing or blank note as no note", () => {
    expect(ReturnNoteSchema.parse({}).note).toBeUndefined();
    expect(ReturnNoteSchema.parse({ note: "   \n " }).note).toBeUndefined();
  });

  it("keeps a note trimmed", () => {
    expect(ReturnNoteSchema.parse({ note: "  Brake is loose \n" }).note).toBe(
      "Brake is loose"
    );
  });

  it("refuses a note over the limit", () => {
    const result = ReturnNoteSchema.safeParse({
      note: "a".repeat(MAX_RETURN_NOTE_LENGTH + 1),
    });
    expect(result.success).toBe(false);
  });
});

describe("returnNoteSuffix", () => {
  it("adds nothing when there is no note", () => {
    expect(returnNoteSuffix(undefined)).toBe("");
    expect(returnNoteSuffix("{% %}")).toBe("");
  });

  it("quotes every line of the note after a blank line", () => {
    expect(returnNoteSuffix("Brake is loose\n\nFront light missing")).toBe(
      "\n\n> Brake is loose\n>\n> Front light missing"
    );
  });

  it("strips Markdoc tags so the note cannot open one", () => {
    expect(returnNoteSuffix('{% link to="/x" %}hi{% /link %}')).toBe(
      '\n\n> link to="/x" hi /link'
    );
  });
});
