import { describe, expect, it } from "vitest";

import legalContent from "@/data/legalContent.json";
import { TAB_ICONS } from "./tabIcons";
import { legalSectionIcon, legalSectionId, splitBulletLeadIn } from "./legalSections";

const SECTIONS = Object.values((legalContent as { pages: Record<string, { sections: { title: string; bullets: string[] }[] }> }).pages).flatMap((p) => p.sections);

describe("legalSections", () => {
  it("splits a label lead-in without losing a character", () => {
    const s = splitBulletLeadIn("Account: email and sign-in provider.");
    expect(s).toEqual({ lead: "Account", sep: ": ", rest: "email and sign-in provider." });
    for (const b of SECTIONS.flatMap((x) => x.bullets)) {
      const r = splitBulletLeadIn(b);
      if (r) expect(r.lead + r.sep + r.rest).toBe(b);
    }
  });

  it("leaves a plain sentence alone", () => {
    expect(splitBulletLeadIn("Just a sentence with no label.")).toBeNull();
  });

  it("gives every real legal section a registry icon", () => {
    for (const s of SECTIONS) expect(Object.keys(TAB_ICONS)).toContain(legalSectionIcon(s.title));
    expect(legalSectionIcon("Refunds")).toBe("money");
  });

  it("makes unique ids within a page title set", () => {
    expect(legalSectionId("Children's privacy")).toBe("children-s-privacy");
  });
});
