// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { SHARE_DOMAIN, SHARE_QR_URL, SHARE_SITE_URL, shareLink } from "./shareLinks";

const LIB = join(process.cwd(), "src", "lib");
const MOBILE = join(process.cwd(), "..", "mobile", "src");

describe("share destination", () => {
  it("points at fantasydesk.app with the share utm params", () => {
    expect(SHARE_SITE_URL).toBe("https://fantasydesk.app");
    expect(SHARE_DOMAIN).toBe("fantasydesk.app");
    expect(SHARE_QR_URL).toBe("https://fantasydesk.app/?utm_source=share&utm_medium=qr&utm_campaign=share_card");
    expect(shareLink("trade")).toBe("https://fantasydesk.app/?utm_source=share&utm_medium=text&utm_campaign=trade");
  });

  it("every web card builder reads the shared constant and hardcodes no domain", () => {
    const dir = join(LIB, "shareCard");
    const cards = readdirSync(dir).filter((f) => f.endsWith("Card.tsx") || f === "frame.tsx");
    expect(cards.length).toBeGreaterThanOrEqual(5);
    for (const f of cards) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(/fantasygmlab\.com|fantasydesk\.app/);
      if (/Scan to try/.test(src) || /SHARE_DOMAIN/.test(src)) expect(src, f).toMatch(/SHARE_DOMAIN/);
    }
    const hub = readFileSync(join(LIB, "tradeHubPresentation.ts"), "utf8");
    expect(hub).not.toMatch(/fantasygmlab\.com|fantasydesk\.app/);
    expect(hub).toMatch(/shareLink\(/);
  });

  it("the mobile card chrome and share sheets read the shared constant", () => {
    const chrome = readFileSync(join(MOBILE, "components", "ShareCardChrome.tsx"), "utf8");
    expect(chrome).toMatch(/SHARE_QR_URL/);
    expect(chrome).toMatch(/SHARE_DOMAIN/);
    expect(chrome).not.toMatch(/https:\/\/fantasy(gmlab|desk)/);
  });
});
