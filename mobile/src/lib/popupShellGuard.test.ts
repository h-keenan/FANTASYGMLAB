import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

// Audit 5 (6, 7, 15): a pop-up with a text field is built on the shared Sheet / ModalFormCard, never a hand-built backdrop + card.
// A hand-built one skipped the keyboard lift, the tap outside and the Back handling the shared one has.
const ROOT = join(import.meta.dirname, "..");
const read = (name: string) => readFileSync(join(ROOT, name), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) walk(path, out);
    else if (/\.tsx$/.test(e.name)) out.push(path);
  }
  return out;
}

// Known gap, owned by the GM orb fix (not this change): the orb sheet's search box has no keyboard lift yet. Remove it from here when fixed.
const KNOWN_GAPS = new Set(["components/GmOrb.tsx"]);

test("any file that puts an Input inside its own SheetModal also uses KeyboardAvoid", () => {
  const offenders: string[] = [];
  for (const file of walk(ROOT)) {
    const name = relative(ROOT, file).split("\\").join("/");
    if (KNOWN_GAPS.has(name)) continue;
    const src = readFileSync(file, "utf8");
    if (/<SheetModal\b/.test(src) && /<(Input|TextInput)\b/.test(src) && !/<KeyboardAvoid\b/.test(src)) offenders.push(name);
  }
  assert.deepEqual(offenders, [], `wrap the form in KeyboardAvoid, or build on components/Sheet: ${offenders.join(", ")}`);
});

test("the trade picker and the percentile explorer are the shared Sheet", () => {
  for (const name of ["components/TradePickerSheet.tsx", "components/PercentileExplorerSheet.tsx"]) {
    const src = read(name);
    assert.match(src, /<Sheet\b/, name);
    assert.doesNotMatch(src, /<SheetModal\b|<Modal\b|<SwipeDismissCard\b/, `${name} must not hand-build its own pop-up`);
  }
});

test("the trade picker list stays virtualized and is never inside a ScrollView", () => {
  const src = read("components/TradePickerSheet.tsx");
  assert.match(src, /<FlatList\b/);
  assert.doesNotMatch(src, /<ScrollView\b|<SheetScrollView\b/);
  // The shared Sheet gives a fill sheet a plain View body, not a ScrollView.
  assert.match(read("components/Sheet.tsx"), /fill \? \(\s*<View style=\{styles\.body\}>/);
});

test("tap outside has one implementation, and a form with typed text does not lose it to a stray tap", () => {
  assert.match(read("components/Sheet.tsx"), /<PopupBackdrop\b/);
  const card = read("components/ModalFormCard.tsx");
  assert.match(card, /<PopupBackdrop onPress=\{onClose\} enabled=\{!dirty\}/);
  // Every form card with an Input says when it is dirty.
  for (const [name, count] of [["screens/HomeScreen.tsx", 2], ["screens/MoreScreen.tsx", 1], ["components/GuestCreateAccountModal.tsx", 1]] as const) {
    const dirty = read(name).match(/\bdirty=\{/g) ?? [];
    assert.ok(dirty.length >= count, `${name}: ${dirty.length} dirty form cards, expected ${count}`);
  }
});

test("only Android Back may step back inside a sheet: a swipe, the X and a tap outside always close it", () => {
  // A swipe has already slid the card off screen, so an onClose that keeps the sheet open leaves an empty dimmed page.
  const sheet = read("components/Sheet.tsx");
  assert.match(sheet, /onRequestClose=\{onBack \?\? onClose\}/);
  assert.equal((sheet.match(/onBack \?\? onClose/g) ?? []).length, 1);
  const picker = read("components/TradePickerSheet.tsx");
  const onClose = /onClose=\{\(\) => \{([\s\S]*?)\n {6}\}\}/.exec(picker)?.[1] ?? "";
  assert.match(onClose, /onClose\(\);/);
  assert.doesNotMatch(onClose, /closeFilters|return;/);
});
