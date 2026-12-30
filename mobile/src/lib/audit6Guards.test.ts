import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

// Audit 6: shared causes. Each test pins the shared step so a screen cannot quietly stop following it.
const ROOT = join(import.meta.dirname, "..");
const read = (name: string) => readFileSync(join(ROOT, name), "utf8");

test("1: the purchase and restore helpers announce the plan change once, for every screen", () => {
  const src = read("lib/revenuecat.ts");
  const purchase = src.slice(src.indexOf("export async function purchasePackage"), src.indexOf("export interface RestoreOutcome"));
  const restore = src.slice(src.indexOf("export async function restorePurchases"), src.indexOf("export async function lapsedTrialExpiration"));
  assert.match(purchase, /announcePlanChanged\(\)/);
  assert.match(restore, /announcePlanChanged\(\)/);
  assert.match(src, /addCustomerInfoUpdateListener/, "a purchase that completes late is announced too");
});

test("1: the root watcher answers the announcement by refetching everything", () => {
  const src = read("components/PurchaseSyncWatcher.tsx");
  assert.match(src, /onPlanChanged\(\(\) => void queryClient\.invalidateQueries\(\)\)/);
});

test("1: screens that keep the plan in their own state follow the plan version", () => {
  for (const name of ["screens/GmGameScreen.tsx", "components/SimWatch.tsx", "components/SimLobbyViews.tsx"]) {
    assert.match(read(name), /usePlanVersion\(\)/, name);
  }
});
