import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Type-scale guard: no arbitrary text sizes / literal font-size on web, and the web ramp equals the app ramp
// (scripts/check_type_scale.mjs; the app's literal-fontSize ratchet is mobile/src/lib/typographyMinimums.test.ts).
describe("type scale scan", () => {
  it("finds no arbitrary text sizes and no web/app ramp drift", () => {
    const script = path.resolve(__dirname, "../../../scripts/check_type_scale.mjs");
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
