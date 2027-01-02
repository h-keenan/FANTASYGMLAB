import test from 'node:test';
import assert from 'node:assert/strict';
import { filtersButtonName, listCountLabel, listEmptyCopy, positionNoun, showMoreLabel } from './listControls.ts';

test("names the count by position", () => {
  assert.equal(listCountLabel(214), "214 players");
  assert.equal(listCountLabel(18, "RB"), "18 running backs");
  assert.equal(listCountLabel(1, "RB"), "1 running back");
  assert.equal(listCountLabel(1200, "ALL"), "1,200 players");
  assert.equal(positionNoun("XYZ"), "players");
});
test("shows the real number on the show-more button", () => {
  assert.equal(showMoreLabel(25, 190), "Show 25 more");
  assert.equal(showMoreLabel(25, 7), "Show 7 more");
  assert.equal(showMoreLabel(25, 0), null);
});
test("names the filters button", () => {
  assert.equal(filtersButtonName(0), "Filters");
  assert.equal(filtersButtonName(2), "Filters, 2 on");
});
test("says why nothing was found", () => {
  assert.deepEqual(listEmptyCopy({ query: "Rivrs", position: "RB", filtersOn: 2 }), {
    title: "No running backs named \u201cRivrs\u201d",
    body: "Check the spelling, or clear the 2 filters.",
    action: "Clear filters",
  });
  const search = listEmptyCopy({ query: "Rivrs", filtersOn: 0 });
  assert.equal(search.title, "No players named \u201cRivrs\u201d");
  assert.equal(search.action, "Clear search");
  const filters = listEmptyCopy({ query: "", position: "WR", filtersOn: 1 });
  assert.equal(filters.title, "No wide receivers match these filters");
  assert.equal(filters.action, "Clear filters");
  assert.equal(listEmptyCopy({ query: " ", filtersOn: 0 }).action, null);
});
