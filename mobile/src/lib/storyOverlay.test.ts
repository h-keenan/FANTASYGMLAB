import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createOverlayStack } from "./overlayStack.ts";

// The weekly recap is a StoryCarousel: its own overlay entry plus the SheetModal it renders. React runs a child's
// effects before its parent's, so the Modal's entry lands first and the story's entry on top of it.
function mountStory(unmanagedModal: boolean) {
  const stack = createOverlayStack();
  const noop = () => undefined;
  if (!unmanagedModal) stack.open({ id: "modal", kind: "sheet", title: "Pop-up", dismiss: noop });
  stack.open({ id: "story", kind: "sheet", title: "Week 5 recap", dismiss: noop });
  return stack;
}

test("a story whose SheetModal registers itself hides its own Modal (the vanishing recap)", () => {
  const stack = mountStory(false);
  assert.equal(stack.isHidden("modal"), true);
});

test("a story whose SheetModal is unmanaged leaves the Modal visible and one entry on the stack", () => {
  const stack = mountStory(true);
  assert.equal(stack.size(), 1);
  assert.equal(stack.isHidden("story"), false);
});

test("a player card opened over the story hides the story, and closing it brings the story back", () => {
  const stack = mountStory(true);
  stack.open({ id: "card", kind: "sheet", title: "Card", dismiss: () => undefined });
  assert.equal(stack.isHidden("story"), true);
  stack.close("card");
  assert.equal(stack.isHidden("story"), false);
});

test("StoryCarousel hands its Modal to the story's own overlay entry (unmanaged), like the shared Sheet", () => {
  const src = readFileSync("src/components/StoryCarousel.tsx", "utf8");
  assert.match(src, /<SheetModal unmanaged /);
});

test("the recap never replaces the stage page: both platforms keep it rendered under the story", () => {
  for (const file of ["src/screens/GmGameScreen.tsx", "../web-next/src/components/SimGameContent.tsx"]) {
    const src = readFileSync(file, "utf8");
    const at = src.indexOf("<SimWeekRecapStory recap={recap}");
    assert.ok(at > 0, file);
    if (file.startsWith("src/")) {
      // The app holds the story in its own HoldWhileClosing slot, outside the stage chain: the stage page is rendered whatever the story does.
      assert.match(src.slice(Math.max(0, at - 400), at), /<HoldWhileClosing>/, file);
      assert.match(src, /\) : \(\s*stageBody\s*\)\}/, file);
    } else assert.match(src.slice(at, at + 700), /\{stageBody\}/, file);
    assert.match(src, /const stageBody = \(/, file);
  }
});
