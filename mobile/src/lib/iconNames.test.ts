import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { ICON_DEFAULT_LABEL, ICON_NAMES, ICON_SIZES, iconA11y, resolveIconSize } from "./iconNames.ts";
import { ICON_PATHS } from "./iconPaths.ts";

describe("icon vocabulary (app twin)", () => {
  it("has the 19 reviewed variants with no duplicates", () => {
    assert.equal(ICON_NAMES.length, 19);
    assert.equal(new Set(ICON_NAMES).size, ICON_NAMES.length);
  });
  it("gives every name path data and a default label, and nothing extra", () => {
    assert.deepEqual(Object.keys(ICON_PATHS).sort(), [...ICON_NAMES].sort());
    assert.deepEqual(Object.keys(ICON_DEFAULT_LABEL).sort(), [...ICON_NAMES].sort());
    for (const name of ICON_NAMES) assert.ok(ICON_PATHS[name].length > 0);
  });
  it("sizes are the three tokens", () => {
    assert.deepEqual(ICON_SIZES, { sm: 16, md: 20, lg: 24 });
    assert.equal(resolveIconSize(undefined), 20);
    assert.equal(resolveIconSize("sm"), 16);
    assert.equal(resolveIconSize(24), 24);
    assert.equal(resolveIconSize(17 as never), 20);
  });
  it("is decorative unless a label is given", () => {
    assert.deepEqual(iconA11y(), { hidden: true });
    assert.deepEqual(iconA11y("Close"), { hidden: false, label: "Close" });
  });
});

// The app has no component test renderer, so the Icon component is pinned at the source level.
describe("mobile Icon component", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "components", "Icon.tsx"), "utf8");
  it("draws the shared paths with react-native-svg and no new dependency", () => {
    assert.match(src, /from 'react-native-svg'/);
    assert.match(src, /ICON_PATHS\[name\]/);
    assert.match(src, /viewBox=\{`0 0 \$\{ICON_GRID\} \$\{ICON_GRID\}`\}/);
    assert.match(src, /strokeWidth=\{ICON_STROKE_WIDTH\}/);
  });
  it("is hidden from assistive tech unless labelled", () => {
    assert.match(src, /accessibilityElementsHidden/);
    assert.match(src, /importantForAccessibility: 'no-hide-descendants'/);
    assert.match(src, /accessibilityRole: 'image'/);
  });
});
