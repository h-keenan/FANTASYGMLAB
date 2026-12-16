#!/usr/bin/env node
// Drift guard for the hand-typed API types in web-next/src/lib/api.ts and
// mobile/src/lib/api.ts. Both files declare the same backend response shapes
// by hand. This fails when an exported interface/type with the SAME NAME has a
// different shape on each side, unless the name is listed (with a reason) in
// scripts/api_type_drift_allowlist.json. It also fails when an allowlist entry
// has converged (remove it) or no longer exists on both sides.
//
// Types that exist on only one side are reported but never fail.
// Next step beyond this guard: export the FastAPI OpenAPI schema and generate
// one shared api-types.ts for both trees.
//
// Usage: node scripts/check_api_type_drift.mjs [--table]   (exit 1 on drift)
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const START = /^export\s+(?:declare\s+)?(interface|type)\s+([A-Za-z0-9_$]+)/;
const NEW_STATEMENT = /^(export|const|let|var|function|async|class|import|interface|type|declare|\/\/|\/\*)/;

export function stripComments(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && n === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && n === "*") {
      const j = src.indexOf("*/", i + 2);
      i = j < 0 ? src.length : j + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// Collapse whitespace and quote/separator style so only shape differences remain.
export function normalizeBody(text) {
  return text
    .replace(/'((?:[^'\\]|\\.)*)'/g, (_m, s) => JSON.stringify(s.replace(/\\'/g, "'")))
    .replace(/;/g, ",")
    .replace(/\s+/g, " ")
    .replace(/,\s*([}\]>)])/g, " $1")
    .replace(/\s*([{}:,|&<>()[\]=?])\s*/g, "$1")
    .replace(/,+$/, "")
    .trim();
}

function splitTopLevel(body) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of body) {
    if ("{[(<".includes(ch)) depth++;
    else if ("}])>".includes(ch)) depth--;
    if (ch === "," && depth === 0) {
      if (cur) parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

// Field order is not part of the shape.
function canonicalFields(fields) {
  return [...fields].map(([k, v]) => `${k}:${v}`).sort().join(",");
}

// Returns Map<name, { kind, text, fields }> for every exported interface/type.
export function extractTypes(source) {
  const lines = stripComments(source).split("\n");
  const result = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = START.exec(lines[i]);
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && !(lines[j] && NEW_STATEMENT.test(lines[j]))) j++;
    const block = lines.slice(i, j).join("\n");
    const text = normalizeBody(block.replace(START, "").replace(/^\s*/, ""));
    let fields = null;
    if (m[1] === "interface") {
      const open = text.indexOf("{");
      const header = text.slice(0, open); // e.g. "extends Foo"
      const inner = text.slice(open + 1, text.lastIndexOf("}"));
      fields = new Map(splitTopLevel(inner).map((f) => {
        const k = f.search(/\??:/);
        return k < 0 ? [f, ""] : [f.slice(0, k + (f[k] === "?" ? 1 : 0)), f.slice(f.indexOf(":", k) + 1)];
      }));
      if (header) fields.set("<extends>", header);
    }
    const prev = result.get(m[2]);
    if (prev && prev.fields && fields) {
      // Interface declaration merging: union the fields.
      for (const [k, v] of fields) prev.fields.set(k, v);
      prev.text = canonicalFields(prev.fields);
    } else if (fields) {
      result.set(m[2], { kind: m[1], text: canonicalFields(fields), fields });
    } else {
      result.set(m[2], { kind: m[1], text, fields });
    }
  }
  return result;
}

export function describeDiff(a, b) {
  if (!a.fields || !b.fields) return "shape differs";
  const out = [];
  for (const [k, v] of a.fields) {
    if (!b.fields.has(k)) out.push(`${k} only in web`);
    else if (b.fields.get(k) !== v) out.push(`${k} type differs`);
  }
  for (const k of b.fields.keys()) if (!a.fields.has(k)) out.push(`${k} only in app`);
  return out.join("; ") || "shape differs";
}

export function compareTypes(web, app, allowlist = {}) {
  const identical = [];
  const drifted = [];
  const webOnly = [];
  const appOnly = [];
  for (const [name, w] of web) {
    const a = app.get(name);
    if (!a) webOnly.push(name);
    else if (a.text === w.text) identical.push(name);
    else drifted.push({ name, detail: describeDiff(w, a) });
  }
  for (const name of app.keys()) if (!web.has(name)) appOnly.push(name);
  const errors = [];
  const driftNames = new Set(drifted.map((d) => d.name));
  for (const d of drifted) {
    if (!(d.name in allowlist)) {
      errors.push(`${d.name}: differs between web-next and mobile (${d.detail}). Make both match the backend response, or add it to scripts/api_type_drift_allowlist.json with a reason.`);
    }
  }
  for (const name of Object.keys(allowlist)) {
    if (!driftNames.has(name)) errors.push(`${name}: allowlisted but no longer drifted or no longer on both sides; remove it from scripts/api_type_drift_allowlist.json`);
  }
  return { identical, drifted, webOnly, appOnly, errors };
}

export function checkApiTypes(root) {
  const read = (p) => readFileSync(path.join(root, p), "utf8");
  const web = extractTypes(read("web-next/src/lib/api.ts"));
  const app = extractTypes(read("mobile/src/lib/api.ts"));
  const allowlist = JSON.parse(read("scripts/api_type_drift_allowlist.json"));
  return compareTypes(web, app, allowlist);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const r = checkApiTypes(root);
  if (process.argv.includes("--table")) {
    console.log(`identical ${r.identical.length}, drifted ${r.drifted.length}, web-only ${r.webOnly.length}, app-only ${r.appOnly.length}`);
    for (const d of r.drifted) console.log(`DRIFT ${d.name}: ${d.detail}`);
    console.log(`WEB-ONLY ${r.webOnly.join(", ")}`);
    console.log(`APP-ONLY ${r.appOnly.join(", ")}`);
  }
  if (r.errors.length) {
    console.error(`API type drift check failed (${r.errors.length}):`);
    for (const e of r.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`API type drift check passed (${r.identical.length} identical, ${r.drifted.length} allowlisted, ${r.webOnly.length} web-only, ${r.appOnly.length} app-only).`);
}
