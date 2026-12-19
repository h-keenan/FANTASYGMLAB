import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  GUIDE_STEPS,
  UNVERIFIED_NOTES,
  allGuideSourceUrls,
  allGuideStrings,
  displayUrl,
  guideStepIndex,
} from "./firstLeagueGuide";

describe("first league guide content", () => {
  it("has the five steps in order, numbered in the summary", () => {
    expect(GUIDE_STEPS.map((s) => s.key)).toEqual(["place", "redraft", "create", "people", "connect"]);
    GUIDE_STEPS.forEach((s, i) => expect(s.summary.startsWith(`Step ${i + 1} of 5.`)).toBe(true));
    expect(guideStepIndex("people")).toBe(3);
  });

  it("shows a source URL for every instruction step and keeps links on the platform's own help domain over https", () => {
    const hosts = ["support.sleeper.com", "support.espn.com", "help.yahoo.com"];
    for (const s of GUIDE_STEPS) {
      const urls = [...s.links, ...(s.platforms ?? []).flatMap((p) => p.links)].map((l) => l.url);
      if (["place", "redraft", "create", "people"].includes(s.key)) expect(urls.length).toBeGreaterThan(0);
    }
    for (const u of allGuideSourceUrls()) {
      const parsed = new URL(u);
      expect(parsed.protocol).toBe("https:");
      expect(hosts).toContain(parsed.host);
    }
    expect(displayUrl("https://support.sleeper.com/en/articles/1")).toBe("support.sleeper.com/en/articles/1");
  });

  it("makes none of the claims the source check removed", () => {
    const text = allGuideStrings().join("\n");
    expect(text).not.toMatch(/15 minutes/i);
    expect(text).not.toMatch(/half-PPR/i);
    expect(text).not.toMatch(/\b12\b/);
    expect(text).not.toMatch(/Moving a Dynasty League/i);
    expect(text).not.toMatch(/\bfree\b/i);
    expect(text).not.toMatch(/no money/i);
    expect(UNVERIFIED_NOTES.length).toBeGreaterThan(0);
  });

  it("keeps the defaults card honest about teams and scoring", () => {
    const create = GUIDE_STEPS.find((s) => s.key === "create")!;
    const by = Object.fromEntries((create.defaults ?? []).map((d) => [d.label, d.value]));
    expect(by.Type).toBe("Redraft");
    expect(by.Draft).toBe("Snake");
    expect(create.defaultsNote).toMatch(/PPR/);
    expect(create.defaultsNote).toMatch(/most common/);
  });

  it("uses no em-dashes, emoji or the word coming soon", () => {
    for (const s of allGuideStrings()) {
      expect(s).not.toContain("—");
      expect(s).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(s).not.toMatch(/coming soon/i);
    }
  });

  it("is byte-identical with its mobile twin", () => {
    const here = readFileSync(path.join(__dirname, "firstLeagueGuide.ts"), "utf8");
    const twin = readFileSync(path.join(__dirname, "../../../mobile/src/lib/firstLeagueGuide.ts"), "utf8");
    expect(twin).toBe(here);
  });
});
