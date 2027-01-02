import { describe, expect, it } from "vitest";

import { NAV_STORAGE_KEY, sessionHintScript } from "@/lib/sessionHint";
import { SHELL_NAV_STORAGE_KEY } from "@/lib/shellNav";

function run(script: string, opts: { stored?: Record<string, string>; search?: string }): string | null {
  const store = opts.stored ?? {};
  const attrs: Record<string, string> = {};
  const fake = {
    localStorage: { getItem: (k: string) => store[k] ?? null },
    location: { search: opts.search ?? "" },
    document: { documentElement: { setAttribute: (k: string, v: string) => void (attrs[k] = v) } },
    URLSearchParams,
  };
  new Function(...Object.keys(fake), script)(...Object.values(fake));
  return attrs["data-session-hint"] ?? null;
}

describe("sessionHintScript", () => {
  it("keeps the nav key in step with the shell", () => {
    expect(NAV_STORAGE_KEY).toBe(SHELL_NAV_STORAGE_KEY);
  });
  it("sets the hint for a saved sign-in with the phone shell on", () => {
    expect(run(sessionHintScript("sb-x-auth-token", undefined), { stored: { "sb-x-auth-token": "{}" } })).toBe("1");
  });
  it("sets nothing without a saved sign-in", () => {
    expect(run(sessionHintScript("sb-x-auth-token", "on"), {})).toBeNull();
  });
  it("sets nothing when the phone shell is turned off (remembered, in the address, or in the build)", () => {
    const stored = { "sb-x-auth-token": "{}" };
    expect(run(sessionHintScript("sb-x-auth-token", "on"), { stored: { ...stored, "fgl:nav": "off" } })).toBeNull();
    expect(run(sessionHintScript("sb-x-auth-token", "on"), { stored, search: "?nav=off" })).toBeNull();
    expect(sessionHintScript("sb-x-auth-token", "off")).toBe("");
    expect(sessionHintScript("sb-x-auth-token", "founder")).toBe("");
  });
  it("lets ?nav=bottom win over a remembered off", () => {
    expect(run(sessionHintScript("sb-x-auth-token", "on"), { stored: { "sb-x-auth-token": "{}", "fgl:nav": "off" }, search: "?nav=bottom" })).toBe("1");
  });
});
