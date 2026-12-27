import assert from "node:assert/strict";
import { test } from "node:test";

import { FIXED_DARK, staticColorImporters } from "./check_app_theme.mjs";

test("only the fixed-dark share cards import the static dark colors", () => {
  assert.deepEqual(staticColorImporters().sort(), [...FIXED_DARK].sort());
});
