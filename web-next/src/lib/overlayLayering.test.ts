import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { OVERLAY_Z } from "./overlayStack";

// Bug (iOS Safari): tapping the opponent on Today opened the team sheet, but Today's tiles painted ON TOP of it while the page was
// still loading. Root fix: the page is one isolated stacking context (.app-shell) under every portaled overlay, and no page
// element uses a z-index in the overlay range. These checks keep both true.
const SRC = join(__dirname, "..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|css)$/.test(name) && !/\.test\./.test(name)) out.push(full);
  }
  return out;
}

describe("overlay layering", () => {
  it("page content (main, Today's shell) is an isolated stacking context that takes no z-index", () => {
    const css = read("app/globals.css");
    const block = (/\.app-shell main,\s*\.today-shell\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(block).toMatch(/isolation:\s*isolate/);
    // A z-index here would lift the page toward the overlays: it has to stay below them.
    expect(block).not.toMatch(/z-index/);
  });

  it("the sheet backdrop is its own isolated layer at the sheet z-index token", () => {
    const ui = read("components/ui/ui.css");
    const block = /\.ui-sheet-backdrop\s*\{([^}]*)\}/.exec(ui)?.[1] ?? "";
    expect(block).toMatch(/isolation:\s*isolate/);
    expect(block).toMatch(new RegExp(`z-index:\\s*${OVERLAY_Z.sheet}\\b`));
    expect(read("app/globals.css")).toMatch(new RegExp(`--z-overlay-sheet:\\s*${OVERLAY_Z.sheet}\\b`));
  });

  it("no page component or stylesheet uses a z-index at or above the sheet layer, except the overlays themselves", () => {
    // Files whose job is to be an overlay (portaled to <body> / fixed full-screen): they may sit at or above the sheet layer.
    const OVERLAYS = new Set([
      "components/ui/ui.css",
      "components/ui/Sheet.tsx",
      "components/ui/StoryCarousel.tsx",
      "components/AlertsDropdown.tsx",
      "components/EmbeddedCheckoutModal.tsx",
      "components/PasswordRecoveryGate.tsx",
      "components/SeasonWrapped.tsx",
      "components/PrivacyMode.tsx",
      "components/SimMoments.tsx", // OverlayPortal dialog
    ]);
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const rel = file.slice(SRC.length + 1);
      if (OVERLAYS.has(rel)) continue;
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/z-index:\s*(\d+)|zIndex:\s*(\d+)|\bz-\[(\d+)\]/g)) {
        const value = Number(match[1] ?? match[2] ?? match[3]);
        if (value >= OVERLAY_Z.sheet) offenders.push(`${rel}: ${match[0]}`);
      }
    }
    // globals.css holds the page-level overlays too (confetti 95, onboarding shell 100): list them so a new one is a conscious add.
    expect(offenders.sort()).toEqual(["app/globals.css: z-index: 100", "app/globals.css: z-index: 95"]);
  });
});
