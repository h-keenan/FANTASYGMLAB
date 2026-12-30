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

test("2/7: Draft & Watch derives its page from the game, reads the history, and never stops silently", () => {
  const src = read("components/SimWatch.tsx");
  assert.match(src, /simWatchStarted\(ctx\.game/);
  assert.match(src, /simWatchHistoryLines\(/);
  assert.match(src, /simWatchProgress\(lines, ctx\.game\.settings, running, ctx\.game\.week\)/);
  assert.match(src, /setStopped\(true\)/);
});

test("5: the friend league home refreshes on return and on a pull, and a finished lesson goes back to it", () => {
  const home = read("components/friends/FriendLeagueHome.tsx");
  assert.match(home, /useIsFocused\(\)/);
  assert.match(home, /<FriendScroll onRefresh=\{load\}>/);
  assert.match(read("screens/LessonScreen.tsx"), /lessonFinishAction\(/);
});

test("6: the News roster digest reports a failed read with the shared strip", () => {
  const src = read("screens/NewsScreen.tsx");
  assert.match(src, /RefreshFailedStrip text="Couldn't load news on your players\."/);
  assert.doesNotMatch(src, /the digest just has no roster section/);
});

test("8: the Paywall buy button waits for a known plan", () => {
  const src = read("screens/PaywallScreen.tsx");
  assert.match(src, /paywallBuyState\(/);
  assert.match(src, /followUp \|\| !canBuy \? null/);
});

test("9: the trial offer flag lives in the per-account store, not plain AsyncStorage", () => {
  const src = read("context/OnboardingContext.tsx");
  assert.doesNotMatch(src, /AsyncStorage\.(get|set|remove)Item\(TRIAL_OFFER_KEY/);
  assert.match(src, /userStorage\s*\.get\(TRIAL_OFFER_KEY\)/);
});

test("10: a Community report hides the trade only after the server took it", () => {
  const src = read("components/SharedTradesFeed.tsx");
  assert.match(src, /COMMUNITY_REPORT_FAILED/);
  assert.doesNotMatch(src, /setReported\(\(prev\) => new Set\(prev\)\.add\(trade\.id\)\);\s*onReport/);
  assert.doesNotMatch(read("screens/CommunityScreen.tsx"), /reportSharedCommunityTrade\(id\)\.catch\(\(\) => \{\}\)/);
});

test("11: the onboarding back paths never land on the welcome card", () => {
  const src = read("screens/OnboardingScreen.tsx");
  assert.match(src, /onboardingBackTarget\(index, startIndex\)/);
  assert.match(src, /Math\.max\(startIndex, /);
});

test("12: the Sim conflict notice follows the reload", () => {
  assert.match(read("screens/GmGameScreen.tsx"), /simConflictNotice\(reloaded\)/);
});

test("Paywall: a plan the server could not read counts as a failed read, never as Free", () => {
  const src = readFileSync(join(ROOT, "screens/PaywallScreen.tsx"), "utf8");
  assert.match(src, /plan === 'unknown'\) throw/);
});
