import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard: nothing under src/ prints a caught error's own text to a person. A screen turns a caught error into plain words with
 * lib/errorMessages.toUserErrorMessage (an ApiError keeps its human message, a connection failure says so, anything else gets
 * the screen's own fallback). Same raw-message pattern as plainErrorCopy.guard.test.ts, but over every source file, so a new
 * screen cannot reintroduce `err instanceof Error ? err.message : ...`.
 *
 * Allowed: code that is not shown to a person (tests, analytics, matching on the text, server routes, the helpers that
 * implement the rule). Each exception is named with its reason; adding one needs a reason here.
 */
const SRC = join(__dirname, "..");
const RAW = /instanceof Error[^:;]*\?[^:;]*\.message|\b(err|e|error|caught)\.message\s*[:)?]|\(err instanceof Error && err\.message\)/;

const ALLOWED: Record<string, string> = {
  "app/error.tsx": "comment only",
  "app/share-card/trade/route.ts": "server JSON route, not rendered to a person",
  "app/share-card/player/route.ts": "server JSON route, not rendered to a person",
  "context/AuthContext.tsx": "wraps auth-provider text that plainAuthError rewrites, and fetch failures it turns into plain copy",
  "components/PortfolioContent.tsx": "matches on the text to pick copy, never prints it",
  "components/SleeperImportForm.tsx": "outcome reason code, mapped to copy before display",
  "components/TrialAccountGate.tsx": "compares the text, never prints it",
  "lib/guestUpgrade.ts": "matches on the text",
  "lib/simErrorText.ts": "the Sim's own plain-words helper",
  "lib/badDayCopy.ts": "matches on the text",
  "lib/transportError.ts": "classifies the text",
  "lib/useShareImage.ts": "analytics label, never shown",
  "lib/multiTeamTrade.ts": "server validation text paired with its own error code copy",
  "lib/errorMessages.ts": "the helper itself",
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("no raw error text shown to people", () => {
  const files = walk(SRC).map((f) => relative(SRC, f));
  it("finds source files", () => expect(files.length).toBeGreaterThan(100));
  it("every file outside the named exceptions uses toUserErrorMessage instead of a raw message", () => {
    const offenders = files.filter((f) => !(f in ALLOWED) && RAW.test(readFileSync(join(SRC, f), "utf8")));
    expect(offenders).toEqual([]);
  });
  it("every named exception still exists", () => {
    for (const f of Object.keys(ALLOWED)) expect(files).toContain(f);
  });
});
