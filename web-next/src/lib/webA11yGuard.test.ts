import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The static accessibility guard for the website: every route has its own title, every role="radio" uses the shared
// useRadioGroup hook, and aria-pressed never sits on a button whose name changes (rules in scripts/check_web_a11y.mjs).
describe("web accessibility guard", () => {
  it("finds no route without its own title, no hand-built radios and no aria-pressed with a changing label", () => {
    const script = path.resolve(__dirname, "../../../scripts/check_web_a11y.mjs");
    let output = "";
    try {
      output = execFileSync("node", [script], { encoding: "utf8", stdio: "pipe" });
    } catch (error) {
      const failure = error as { stderr?: string; stdout?: string };
      throw new Error(failure.stderr || failure.stdout || String(error));
    }
    expect(output).toContain("ok");
  });
});
