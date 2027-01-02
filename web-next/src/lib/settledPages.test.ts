import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Settled pages guard: a page that settles together keeps its gate, and the modules it waits for keep reporting
// (rules live in scripts/check_settled_pages.mjs, which also scans mobile/).
describe("settled pages scan", () => {
  it("keeps every settled page on the shared gate", () => {
    const script = path.resolve(__dirname, "../../../scripts/check_settled_pages.mjs");
    let output = "";
    try {
      output = execFileSync("node", [script], { encoding: "utf8", stdio: "pipe" });
    } catch (error) {
      const failure = error as { stderr?: string; stdout?: string };
      throw new Error(failure.stderr || failure.stdout || String(error));
    }
    expect(output).toContain("passed");
  });
});
