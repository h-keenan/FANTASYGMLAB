#!/usr/bin/env node
// Regenerates web-next/public/og-image.png: the 1200x630 card shown when a FantasyDesk link is shared.
//
//   node scripts/generate_og_image.mjs          (needs Google Chrome; macOS path below, or set CHROME_BIN)
//
// The picture is drawn as HTML (the real lockup, the stadium background, our own helmets from web-next/src/lib/teamHelmet.ts and
// the example trade from web-next/src/lib/landingTrade.ts) and screenshotted by headless Chrome, then reduced to an 8-bit palette
// PNG with ImageMagick (`magick`) so it stays well under 300 KB. Players are made up; the card is an example, as on the front page.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "web-next/public");
const out = path.join(pub, "og-image.png");
const CHROME = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const { HELMET_EAR, HELMET_MASK, HELMET_SHELL, HELMET_SHINE, HELMET_STRIPE, HELMET_VIEW, teamHelmetColors } = await import(
  pathToFileURL(path.join(root, "web-next/src/lib/teamHelmet.ts")).href
);
const { LANDING_TRADE } = await import(pathToFileURL(path.join(root, "web-next/src/lib/landingTrade.ts")).href);

function helmet(team, width) {
  const c = teamHelmetColors(team);
  const { x, y, w, h } = HELMET_VIEW;
  const rim = "rgb(255 255 255 / 0.55)";
  return `<svg viewBox="${x} ${y} ${w} ${h}" width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round" style="flex:none">
    ${HELMET_MASK.map((d) => `<path d="${d}" stroke="${rim}" stroke-width="4.6"/>`).join("")}
    ${HELMET_MASK.map((d) => `<path d="${d}" stroke="${c.trim}" stroke-width="3"/>`).join("")}
    <path d="${HELMET_SHELL}" fill="${c.shell}" stroke="${rim}" stroke-width="1.6"/>
    <path d="${HELMET_STRIPE}" fill="${c.trim}"/>
    <path d="${HELMET_SHINE}" stroke="#fff" stroke-opacity=".28" stroke-width="2.6"/>
    <circle cx="${HELMET_EAR.cx}" cy="${HELMET_EAR.cy}" r="${HELMET_EAR.outer}" fill="${c.trim}"/>
    <circle cx="${HELMET_EAR.cx}" cy="${HELMET_EAR.cy}" r="${HELMET_EAR.inner}" fill="${c.shell}"/></svg>`;
}

const row = (r) =>
  `<div class="row">${r.pick ? `<span class="pick">${r.pick}</span>` : helmet(r.team, 68)}<div><b>${r.name}</b>${r.detail ? `<span>${r.detail}</span>` : ""}</div></div>`;

const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;color:#f7f8fa;font:400 28px/1.3 -apple-system,"SF Pro Display",Inter,"Helvetica Neue",Arial,sans-serif;position:relative;background:#05070b}
.bg{position:absolute;inset:0;background:linear-gradient(rgb(5 7 11 / .78),rgb(5 7 11 / .9)),url("${pathToFileURL(path.join(pub, "landing/stadium-bg.jpg")).href}") center 30%/cover}
.wrap{position:relative;display:flex;align-items:center;gap:56px;height:100%;padding:0 72px}
.left{flex:1;min-width:0}
.logo{width:330px;display:block;filter:brightness(0) invert(1)}
h1{font-size:60px;line-height:1.08;letter-spacing:-.03em;font-weight:750;margin:44px 0 26px}
.url{font-size:28px;color:#a8adb7}
.card{width:470px;flex:none;padding:30px 34px;border:2px solid #343943;border-radius:40px;background:rgb(24 28 34 / .88)}
.label{font-size:24px;color:#a8adb7;margin:0 0 14px}
.row{display:flex;align-items:center;gap:22px;margin-bottom:16px}
.row b{display:block;font-size:30px;font-weight:650;line-height:1.2}
.row div span{display:block;font-size:24px;color:#a8adb7}
.row .pick{flex:none;width:68px;height:56px;display:grid;place-items:center;color:#f7f8fa;font-size:26px;border:2px solid #64748b;border-radius:14px;font-weight:700;font-size:26px}
.rule{border-top:2px solid #2f343d;margin:14px 0 18px}
</style><div class="bg"></div><div class="wrap">
<div class="left"><img class="logo" src="${pathToFileURL(path.join(pub, "fantasydesk-lockup.png")).href}"><h1>See if your trade is fair before you send it.</h1><div class="url">fantasydesk.app</div></div>
<div class="card"><p class="label">You get</p>${LANDING_TRADE.get.map(row).join("")}<div class="rule"></div><p class="label">You send</p>${LANDING_TRADE.send.map(row).join("")}</div>
</div>`;

const dir = mkdtempSync(path.join(os.tmpdir(), "og-"));
try {
  const page = path.join(dir, "og.html");
  const raw = path.join(dir, "raw.png");
  writeFileSync(page, html);
  const shot = spawnSync(CHROME, ["--headless=new", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1200,630", `--screenshot=${raw}`, "--virtual-time-budget=3000", pathToFileURL(page).href], { stdio: "ignore" });
  if (shot.status !== 0) throw new Error("Chrome could not draw the card");
  const small = spawnSync("magick", [raw, "-strip", "-colors", "128", "-define", "png:compression-level=9", `PNG8:${out}`], { stdio: "inherit" });
  if (small.status !== 0) throw new Error("ImageMagick (magick) is needed to shrink the PNG");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`wrote ${path.relative(root, out)} (${Math.round(statSync(out).size / 1024)} KB)`);
