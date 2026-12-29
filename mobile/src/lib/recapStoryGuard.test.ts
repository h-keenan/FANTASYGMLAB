import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(`src/${path}`, "utf8");
const story = read("components/SimRecapStory.tsx");
const carousel = read("components/StoryCarousel.tsx");

// Cause of the recap glitch: components defined inside the render function get a new identity every render, so React
// remounted every page (entrance fades, confetti, score count-up replayed whenever the game screen handed down a new ctx).
test("the recap story defines no component inside its render function", () => {
  const body = story.slice(story.indexOf("export default function SimWeekRecapStory"));
  assert.doesNotMatch(body, /^ {2}const [A-Z]\w* = \(/m);
  assert.doesNotMatch(body, /^ {2}function [A-Z]\w*\(/m);
});

test("the score is a UI-thread roll with a fixed layout, not a per-frame state update", () => {
  assert.doesNotMatch(story, /\bCountUp\b/);
  assert.match(story, /<TickNumber variant="roll" countKey=/);
  assert.match(story, /fontVariant: \['tabular-nums'\]/);
  // The roll's glyphs are laid out from the final number from the first frame (startChar), so nothing shifts as it counts.
  assert.match(read("components/TickNumber.tsx"), /startChar=\{firstRun \? '0' : undefined\}/);
});

// Cause of "closes the recap, opens the card, reopens the recap": the card was a second top-level Modal, so the overlay stack hid the story's.
test("a player opened from the recap is a layer of the story's own Modal", () => {
  const screen = read("screens/GmGameScreen.tsx");
  assert.match(story, /openPlayer: setRecapPlayer/);
  assert.match(story, /\{recapPlayer \? outerCtx\.renderPlayerSheet\?\.\(recapPlayer, \(\) => setRecapPlayer\(null\), actions\.dismiss\)/);
  // A team sheet opened from the standings is a layer too (it used to hide the story and bring it back).
  assert.match(story, /openTeam: setRecapTeam/);
  assert.match(story, /\{recapTeam \? outerCtx\.renderTeamSheet\?\.\(recapTeam, \(\) => setRecapTeam\(null\), actions\.dismiss\)/);
  assert.match(screen, /renderTeamSheet: \(teamId, close, leave\)/);
  assert.doesNotMatch(screen, /\{sheetTeam \? \(\s*<SimTeamSheet/);
  assert.match(carousel, /\{layer\}\s*\n\s*<\/SheetModal>/);
  assert.match(screen, /renderPlayerSheet: \(player, close, leave\)/);
  assert.match(read("components/SimGameParts.tsx"), /renderPlayerSheet\?:/);
});

test("the story's overlay entry does not churn when the caller passes a new onClose", () => {
  assert.match(carousel, /dismissRef\.current = onClose/);
  assert.match(carousel, /\}, \[id, title, closing\]\);/); // `closing`: a story held by its owner is no longer an open pop-up
});

// Cause of the white flash: a non-transparent iOS Modal has a white window behind the card that shrinks under the finger.
test("the story Modal is transparent over the app's dark base, and carries the shared animated background", () => {
  assert.match(carousel, /<SheetModal unmanaged visible=\{!hidden\} transparent animationType="fade"/);
  assert.doesNotMatch(carousel, /transparent=\{false\}/);
  assert.match(carousel, /import AppBackground from '\.\/AppBackground'/);
  assert.match(carousel, /<AppBackground \/>/);
  assert.match(carousel, /backdrop: \{ backgroundColor: colors\.background \}/);
});

test("the lowest scorer shows the short name and leaves an empty projection out", () => {
  assert.match(story, /name: shortPlayerName\(player\.name\)/);
  assert.match(story, /proj != null \? <AppText[^>]*>\{`Proj /);
  assert.doesNotMatch(story, /Proj -|PROJ -/);
});
