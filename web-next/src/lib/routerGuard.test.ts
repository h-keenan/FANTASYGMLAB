import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("page changes from our own buttons", () => {
  it("use lib/useAppRouter, so closing a pop-up can never cancel the page the same tap asked for", () => {
    const out = execSync("grep -rlE 'useRouter[^;]*from \"next/navigation\"' src --include='*.ts' --include='*.tsx' || true", { encoding: "utf8" });
    const files = out.split("\n").filter((f) => f && !f.includes(".test.") && f !== "src/lib/useAppRouter.ts");
    expect(files).toEqual([]);
  });
});
