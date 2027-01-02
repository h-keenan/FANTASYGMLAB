import { describe, expect, it } from "vitest";

import { CONNECT_CHECKING_LABEL, CONNECT_CHECKING_SLOW_LABEL, CONNECT_CHECKING_SLOW_MS, connectCheckingLines } from "./connectChecking";

describe("connectCheckingLines", () => {
  it("says nothing when nothing is being looked up", () => {
    expect(connectCheckingLines(false, 0)).toEqual([]);
    expect(connectCheckingLines(false, 60_000)).toEqual([]);
  });

  it("shows the first line at once", () => {
    expect(connectCheckingLines(true, 0)).toEqual([CONNECT_CHECKING_LABEL]);
  });

  it("adds the slow line only from the threshold on", () => {
    expect(connectCheckingLines(true, CONNECT_CHECKING_SLOW_MS - 1)).toEqual([CONNECT_CHECKING_LABEL]);
    expect(connectCheckingLines(true, CONNECT_CHECKING_SLOW_MS)).toEqual([CONNECT_CHECKING_LABEL, CONNECT_CHECKING_SLOW_LABEL]);
  });
});
