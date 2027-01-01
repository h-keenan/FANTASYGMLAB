// Theme contrast guard ("route-overflow" CI job): renders REAL pages at 390px in light AND dark (prefers-color-scheme) and runs axe-core's
// color-contrast rule on them, so a surface or text pinned to one theme (black page in light mode, unreadable grey text) fails here and
// not only in the token table (lib/contrast.test.ts). Pages need no account: landing, pricing, sign-in (header Log in), onboarding first steps,
// the sample league Today, and the signed-out Account page. It also asserts the page background really follows the theme.
//   PW_CORE=.../playwright-core/index.mjs AXE_CORE=.../axe.min.js BASE=http://localhost:3231 node scripts/sim_layout_playwright/theme_contrast.mjs
import fs from "fs";

const pw = await import(process.env.PW_CORE || "playwright-core");
const engine = process.env.BROWSER === "webkit" ? pw.webkit : pw.chromium;
const BASE = process.env.BASE || "http://localhost:3231";
const axeSource = fs.readFileSync(process.env.AXE_CORE || "node_modules/axe-core/axe.min.js", "utf8");
const OUT = process.env.OUT || "";
const W = Number(process.env.WIDTH || 390);

const click = (text) => async (page) => {
  await page.getByText(text, { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(600);
};
const STEPS = [
  { name: "landing", path: "/" },
  { name: "pricing", path: "/pricing" },
  { name: "sign-in", path: "/", act: click("Log in") },
  { name: "onboarding-1", path: "/", act: click("Connect my league, free") },
  { name: "onboarding-2", path: "/", act: async (page) => { await click("Connect my league, free")(page); await click("Get started")(page); } },
  { name: "sample-league-today", path: "/sample-league" },
  { name: "account", path: "/account" },
];

const luminance = (rgb) => {
  const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const browser = await engine.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let bad = 0;
for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: 844 }, colorScheme: scheme, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem("fgl:theme-mode", "auto"); } catch {} });
  await ctx.route("**/*", (route) => { const u = route.request().url(); return u.startsWith(BASE) || u.startsWith("data:") || u.startsWith("blob:") ? route.continue() : route.abort(); });
  for (const step of STEPS) {
    const page = await ctx.newPage();
    const fails = [];
    try {
      await page.goto(BASE + step.path, { waitUntil: "load", timeout: 120000 });
      await page.evaluate(() => document.fonts && document.fonts.ready);
      if (step.act) await step.act(page);
      await page.waitForTimeout(400);
      // The page (or the full-screen onboarding stage on top of it) must be light in light mode and dark in dark mode.
      const bg = await page.evaluate(() => {
        const stage = document.querySelector(".onboarding-shell");
        return getComputedStyle(stage || document.body).backgroundColor;
      });
      const lum = luminance(bg);
      if (scheme === "light" && lum < 0.5) fails.push(`page background ${bg} is dark in light mode`);
      if (scheme === "dark" && lum > 0.2) fails.push(`page background ${bg} is light in dark mode`);
      await page.addScriptTag({ content: axeSource });
      const res = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] }, resultTypes: ["violations"] });
        return r.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")} :: ${(n.any[0] && n.any[0].message) || v.help}`.slice(0, 260)));
      });
      for (const r of res.slice(0, 8)) fails.push(`contrast: ${r}`);
      if (res.length > 8) fails.push(`...and ${res.length - 8} more`);
      if (OUT) await page.screenshot({ path: `${OUT}/${step.name}_${W}_${scheme}.png` });
    } catch (e) {
      fails.push(`step failed: ${String(e).slice(0, 200)}`);
    }
    console.log(`${fails.length ? "FAIL" : "ok  "} ${step.name}@${W} ${scheme}${fails.length ? "\n     " + fails.join("\n     ") : ""}`);
    if (fails.length) bad += 1;
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (bad) { console.error(`${bad} page(s) fail the theme contrast guard`); process.exit(1); }
console.log("Theme contrast guard passed (light and dark).");
