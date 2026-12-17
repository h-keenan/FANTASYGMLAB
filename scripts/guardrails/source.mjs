// Shared helpers for the copy guardrail scans (check_emdash_copy, check_caps_copy, check_copy_clamp).
// Line-based on purpose, like check_onboarding_copy.mjs: no install and no parser needed in CI.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKIP_DIR = /^(node_modules|\.next|\.expo|dist|build|coverage|__snapshots__)$/;

/** Client source files (web-next/src and mobile/src), tests excluded. */
export function sourceFiles(exts) {
  const out = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        if (!SKIP_DIR.test(name)) walk(full);
      } else if (exts.test(name) && !/\.(test|spec)\./.test(name)) out.push(full);
    }
  };
  for (const tree of ["web-next/src", "mobile/src"]) walk(path.join(ROOT, tree));
  return out.map((abs) => ({ abs, rel: path.relative(ROOT, abs).split(path.sep).join("/") }));
}

// The lines of a file with comments blanked out (block comments across lines, line comments, JSX comment blocks).
export function codeLines(text) {
  let inBlock = false;
  return text.split("\n").map((line) => {
    let code = line;
    if (inBlock) {
      const end = code.indexOf("*/");
      if (end === -1) return "";
      inBlock = false;
      code = code.slice(end + 2);
    }
    for (;;) {
      code = code.replace(/\/\*.*?\*\//g, " ");
      const open = code.indexOf("/*");
      if (open === -1) break;
      inBlock = true;
      code = code.slice(0, open);
      break;
    }
    return code.replace(/(^|[\s;,{(])\/\/.*$/, "$1");
  });
}

/**
 * Ratchet check. `found` is Map<file, count>. `allow` is { file: { max, why } }.
 * A file may have at most `max` hits; a file under its max must lower it, so the list only shrinks.
 */
export function ratchet(found, allow, label) {
  const problems = [];
  for (const [file, count] of found) {
    const a = allow[file];
    if (!a) problems.push(`${file}: ${count} ${label} (not allowed; fix it or add a reasoned entry to the allowlist)`);
    else if (count > a.max) problems.push(`${file}: ${count} ${label}, allowlist permits ${a.max}`);
  }
  for (const [file, a] of Object.entries(allow)) {
    const count = found.get(file) ?? 0;
    if (!a.why) problems.push(`${file}: allowlist entry has no reason`);
    if (count < a.max) problems.push(`${file}: allowlist says ${a.max} but only ${count} found; lower it to ${count}${count === 0 ? " (remove the entry)" : ""}`);
  }
  return problems;
}

export function finish(name, problems, hint, summary) {
  if (problems.length) {
    console.error(`${name} failed. ${hint}\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`${name}: ok (${summary})`);
}
