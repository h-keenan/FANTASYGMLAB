import assert from "node:assert/strict";
import test from "node:test";

import { requestSimPlayerSearchFocus, subscribeSimPlayerSearchFocus, takeSimPlayerSearchFocus } from "./simSearchFocus.ts";

test("a request before the box exists is kept for it, once", () => {
  requestSimPlayerSearchFocus();
  assert.equal(takeSimPlayerSearchFocus(), true);
  assert.equal(takeSimPlayerSearchFocus(), false);
});

test("a box already on screen hears the request live and nothing is left pending", () => {
  let heard = 0;
  const off = subscribeSimPlayerSearchFocus(() => { heard += 1; });
  requestSimPlayerSearchFocus();
  assert.equal(heard, 1);
  assert.equal(takeSimPlayerSearchFocus(), false);
  off();
});
