// @vitest-environment node
import assert from "node:assert/strict";
import { describe, it } from "vitest";

import { BIRTH_NOTE, BIRTH_TITLE, EMPTY_BIRTH, birthBody, birthComplete, birthMonthLabel, birthMonthOptions, birthYearOptions } from "./simBirth.ts";

describe("the birth month and year step", () => {
  it("asks neutrally and never names the age that passes except in the keep-note", () => {
    assert.equal(BIRTH_TITLE, "When were you born?");
    assert.equal(BIRTH_NOTE, "We only keep whether you're 13 or older, never your birthday.");
  });
  it("lists twelve months and 111 years from this year back, in order", () => {
    const months = birthMonthOptions();
    assert.equal(months.length, 12);
    assert.deepEqual([months[0], months[11]], [{ value: 1, label: "January" }, { value: 12, label: "December" }]);
    const years = birthYearOptions(Date.UTC(2027, 0, 5));
    assert.equal(years.length, 111);
    assert.deepEqual([years[0]!.value, years[110]!.value], [2027, 1917]);
    assert.ok(years.every((y, i) => i === 0 || y.value === years[i - 1]!.value - 1));
  });
  it("builds the body only when both are picked", () => {
    assert.equal(birthBody(EMPTY_BIRTH), null);
    assert.equal(birthBody({ month: 5, year: null }), null);
    assert.equal(birthBody({ month: null, year: 2000 }), null);
    assert.deepEqual(birthBody({ month: 5, year: 2000 }), { birth_month: 5, birth_year: 2000 });
    assert.equal(birthComplete({ month: 13, year: 2000 }), false);
    assert.equal(birthComplete({ month: 1.5, year: 2000 }), false);
  });
  it("names a month", () => {
    assert.equal(birthMonthLabel(3), "March");
    assert.equal(birthMonthLabel(null), "");
    assert.equal(birthMonthLabel(0), "");
  });
});
