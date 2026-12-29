#!/usr/bin/env node
// Guard for Season Wrapped's shared copy (the onboarding shared-steps approach): web and the app render the SAME deck, so the
// module that holds every card's copy and numbers (lib/wrappedDeck.ts) and the card views it reads (lib/wrapped.ts) must be
// byte-identical in both trees, and none of the deck's user-facing text may carry an em-dash (house rule). Comments are ignored.
//
// Usage: node scripts/check_wrapped_copy.mjs   (exit 1 on any violation)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TWINS = ["src/lib/wrappedDeck.ts", "src/lib/wrapped.ts", "src/lib/wrappedRecap.ts"];
export const COPY_FILES = [
  "web-next/src/lib/wrappedDeck.ts",
  "web-next/src/lib/wrappedRecap.ts",
  "web-next/src/components/WrappedRecapSlides.tsx",
  "mobile/src/components/WrappedRecapSlides.tsx",
  "web-next/src/components/SeasonWrappedDeck.tsx",
  "web-next/src/lib/shareCard/wrappedCard.tsx",
  "mobile/src/components/SeasonWrappedDeck.tsx",
  "mobile/src/components/WrappedShareCard.tsx",
];

/** Code lines only (line and block comments stripped), for the em-dash scan. */
export function codeLines(source) {
  let inBlock = false;
  return source.split("\n").map((line) => {
    let code = line;
    if (inBlock) {
      const end = code.indexOf("*/");
      if (end === -1) return "";
      inBlock = false;
      code = code.slice(end + 2);
    }
    code = code.replace(/\/\*.*?\*\//g, "");
    const open = code.indexOf("/*");
    if (open !== -1) {
      inBlock = true;
      code = code.slice(0, open);
    }
    return code.replace(/(^|\s)\/\/.*$/, "$1");
  });
}

export function check(root = ROOT) {
  const errors = [];
  for (const rel of TWINS) {
    const web = path.join(root, "web-next", rel);
    const app = path.join(root, "mobile", rel);
    if (!existsSync(web) || !existsSync(app)) {
      errors.push(`${rel}: missing in one of web-next/ and mobile/`);
      continue;
    }
    if (readFileSync(web, "utf8") !== readFileSync(app, "utf8")) errors.push(`${rel}: the web and app copies differ (they must stay byte-identical; edit one and copy it over)`);
  }
  for (const rel of COPY_FILES) {
    const full = path.join(root, rel);
    if (!existsSync(full)) continue;
    codeLines(readFileSync(full, "utf8")).forEach((code, i) => {
      if (code.includes("—") || /&mdash;|\\u2014/.test(code)) errors.push(`${rel}:${i + 1}: em-dash in Season Wrapped copy (use a colon, period or comma)`);
    });
  }
  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = check();
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log("check_wrapped_copy: ok");
}
