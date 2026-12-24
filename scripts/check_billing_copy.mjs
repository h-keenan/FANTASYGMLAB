#!/usr/bin/env node
// Guard for the billing-source routing copy: web and the app share ONE module (lib/billingSource.ts), so the two copies must be
// byte-identical and carry no em-dash (house rule). Comments are ignored. Follows check_wrapped_copy.mjs.
//
// Usage: node scripts/check_billing_copy.mjs   (exit 1 on any violation)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { codeLines } from "./check_wrapped_copy.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TWIN = "src/lib/billingSource.ts";

export function check(root = ROOT) {
  const errors = [];
  const web = path.join(root, "web-next", TWIN);
  const app = path.join(root, "mobile", TWIN);
  if (!existsSync(web) || !existsSync(app)) return [`${TWIN}: missing in one of web-next/ and mobile/`];
  const webSrc = readFileSync(web, "utf8");
  if (webSrc !== readFileSync(app, "utf8")) errors.push(`${TWIN}: the web and app copies differ (they must stay byte-identical; edit one and copy it over)`);
  codeLines(webSrc).forEach((code, i) => {
    if (code.includes("—") || /&mdash;|\\u2014/.test(code)) errors.push(`${TWIN}:${i + 1}: em-dash in billing copy (use a colon, period or comma)`);
  });
  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = check();
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log("check_billing_copy: ok");
}
