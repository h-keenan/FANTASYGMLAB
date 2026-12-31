import { describe, expect, it } from "vitest";

import { ROOKIE_BOARD_PENDING_ACTION, rookieBoardPendingNote } from "./adpPresentation";

describe("rookie board before the new class is in", () => {
  it("says the class is not in yet and points to College Prospects", () => {
    const note = rookieBoardPendingNote(2027);
    expect(note).toMatch(/^The 2027 rookie class is not in yet\./);
    expect(note).toContain("College Prospects");
    expect(ROOKIE_BOARD_PENDING_ACTION).toBe("See College Prospects");
    expect(rookieBoardPendingNote(null)).toMatch(/^The new rookie class is not in yet\./);
  });
});
