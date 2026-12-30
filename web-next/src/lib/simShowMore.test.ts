import { expect, it as test } from "vitest";

import { simShowMoreStep } from "./simGame";

const base = { loaded: 40, remaining: 0, page: 1, total: 200, busy: false };

test("a tap while a page is loading does nothing, so it is never replaced by the next one", () => {
  expect(simShowMoreStep({ ...base, page: 2, busy: true })).toEqual({ reveal: false, page: null, retry: false });
});

test("rows already loaded are revealed before any server page is asked for", () => {
  expect(simShowMoreStep({ ...base, remaining: 10 })).toEqual({ reveal: true, page: null, retry: false });
});

test("the next page comes from what has landed", () => {
  expect(simShowMoreStep(base).page).toBe(2);
  expect(simShowMoreStep({ ...base, loaded: 80, page: 2 }).page).toBe(3);
});

test("a failed page is asked for again, not skipped", () => {
  // Page 2 was requested (page is 2) but only page 1 landed: the same page again.
  expect(simShowMoreStep({ ...base, page: 2 })).toEqual({ reveal: true, page: null, retry: true });
});

test("duplicates dropped from a page do not skip a page", () => {
  expect(simShowMoreStep({ ...base, loaded: 75, page: 2 }).page).toBe(3);
});

test("no page past the last one is asked for", () => {
  expect(simShowMoreStep({ ...base, loaded: 80, page: 2, total: 80 })).toEqual({ reveal: true, page: null, retry: false });
});
