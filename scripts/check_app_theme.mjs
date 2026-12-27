#!/usr/bin/env node
// Guard: every app screen and component follows the Day/Night/Auto setting (context/ThemeModeContext.tsx useThemeMode().colors).
// The static `colors` export in theme.ts is always the dark palette, so importing it freezes a screen dark in light mode. The only
// files allowed to are the share cards: they render an image to share, always dark (like web's share-card PNGs), so they must not follow
// the device. The list can only shrink; a new file importing static `colors` fails.
//
// Usage: node scripts/check_app_theme.mjs   (exit 1 on any violation)
import fs from "node:fs";
import path from "node:path";
import { ROOT, sourceFiles, finish } from "./guardrails/source.mjs";

export const FIXED_DARK = new Set([
  "mobile/src/components/ShareCardChrome.tsx",
  "mobile/src/components/WrappedShareCard.tsx",
  "mobile/src/components/BasketballRecapShareCard.tsx",
  "mobile/src/components/TradeShareCard.tsx",
  "mobile/src/components/PlayerShareCard.tsx",
  "mobile/src/components/PortfolioShareCard.tsx",
  "mobile/src/components/MultiTeamTradeShareCard.tsx",
  "mobile/src/components/CompareShareCard.tsx",
  "mobile/src/components/RecapShareCard.tsx",
  "mobile/src/components/SimReviewShareCard.tsx",
]);

// `import { colors, ... } from '../theme'` (possibly multi-line): the bare name `colors`, not darkColors / lightColors / ThemeColors.
const STATIC_IMPORT = /import\s*\{([^}]*)\}\s*from\s*['"](?:\.\.?\/)+(?:src\/)?theme['"]/g;

export function staticColorImporters() {
  const out = [];
  for (const { abs, rel } of sourceFiles(/\.tsx?$/)) {
    if (rel === "mobile/src/theme.ts" || !rel.startsWith("mobile/")) continue;
    const text = fs.readFileSync(abs, "utf8");
    for (const m of text.matchAll(STATIC_IMPORT)) if (m[1].split(",").some((n) => n.trim() === "colors")) out.push(rel);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const found = staticColorImporters();
  const problems = [];
  for (const rel of found) if (!FIXED_DARK.has(rel)) problems.push(`${rel}: imports the static dark \`colors\`; read colors from useThemeMode() and build styles with useMemo so the screen follows Day/Night/Auto`);
  for (const rel of FIXED_DARK) if (!found.includes(rel)) problems.push(`${rel}: no longer imports static colors; remove it from FIXED_DARK in scripts/check_app_theme.mjs`);
  finish("check_app_theme", problems, "App screens follow light mode through useThemeMode().", `${found.length} fixed-dark share cards, every other file follows the theme`);
}
