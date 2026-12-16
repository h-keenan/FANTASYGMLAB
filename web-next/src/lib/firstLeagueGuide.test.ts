import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  GUIDE_CONTENT,
  GUIDE_COPY,
  GUIDE_PLATFORMS,
  INVITE_MESSAGE,
  RECOMMENDED_SETTINGS,
  UNVERIFIED_NOTES,
  allGuideSourceUrls,
  isGuidePlatform,
} from "./firstLeagueGuide";

function everyString(): string[] {
  const out: string[] = [...Object.values(GUIDE_COPY), INVITE_MESSAGE];
  for (const p of GUIDE_PLATFORMS) {
    const c = GUIDE_CONTENT[p];
    out.push(c.name, c.summary, c.note ?? "");
    for (const s of c.steps) out.push(s.title, s.body, s.source.label);
  }
  for (const s of RECOMMENDED_SETTINGS) out.push(s.label, s.value, s.why);
  return out;
}

describe("first league guide content", () => {
  it("covers Sleeper, ESPN and Yahoo, each with at least one step", () => {
    expect([...GUIDE_PLATFORMS]).toEqual(["sleeper", "espn", "yahoo"]);
    for (const p of GUIDE_PLATFORMS) {
      expect(GUIDE_CONTENT[p].key).toBe(p);
      expect(GUIDE_CONTENT[p].steps.length).toBeGreaterThan(0);
    }
    expect(isGuidePlatform("espn")).toBe(true);
    expect(isGuidePlatform("nfl")).toBe(false);
  });

  it("cites every step to the platform's own help domain over https", () => {
    const hosts: Record<string, string> = { sleeper: "support.sleeper.com", espn: "www.espn.com", yahoo: "help.yahoo.com" };
    for (const p of GUIDE_PLATFORMS) {
      for (const s of GUIDE_CONTENT[p].steps) {
        const u = new URL(s.source.url);
        expect(u.protocol).toBe("https:");
        expect(u.host).toBe(hosts[p]);
      }
    }
    expect(allGuideSourceUrls().every((u) => u.startsWith("https://"))).toBe(true);
  });

  it("has a labelled suggestion block and a short invite message", () => {
    expect(GUIDE_COPY.settingsNote).toMatch(/suggestion/i);
    expect(RECOMMENDED_SETTINGS.map((s) => s.label)).toEqual(["Format", "Teams", "Scoring", "Lineup"]);
    const byLabel = Object.fromEntries(RECOMMENDED_SETTINGS.map((s) => [s.label, s]));
    expect(byLabel.Format.value).toBe("Redraft");
    expect(byLabel.Teams.value).toBe("10 to 12");
    expect(byLabel.Scoring.value).toBe("Standard");
    expect(byLabel.Scoring.why).not.toMatch(/ppr/i);
    expect(INVITE_MESSAGE.length).toBeLessThan(300);
  });

  it("keeps unverified steps out of the instructions", () => {
    expect(UNVERIFIED_NOTES.length).toBeGreaterThan(0);
    expect(GUIDE_CONTENT.yahoo.steps.some((s) => /public league/i.test(s.title))).toBe(false);
  });

  it("uses no em-dashes in user copy", () => {
    for (const s of everyString()) expect(s).not.toContain("—");
  });

  it("is byte-identical with its mobile twin", () => {
    const here = readFileSync(path.join(__dirname, "firstLeagueGuide.ts"), "utf8");
    const twin = readFileSync(path.join(__dirname, "../../../mobile/src/lib/firstLeagueGuide.ts"), "utf8");
    expect(twin).toBe(here);
  });
});
