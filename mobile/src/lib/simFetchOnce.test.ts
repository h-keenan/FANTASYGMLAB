import assert from "node:assert/strict";
import test from "node:test";

import { simFetchOnce, simFetchOnceReset } from "./simFetchOnce.ts";

test("two panels asking for the same thing send one request", async () => {
  simFetchOnceReset();
  let calls = 0;
  const load = async () => ++calls;
  const [a, b] = await Promise.all([simFetchOnce("home:g:1", load, 0), simFetchOnce("home:g:1", load, 10)]);
  assert.equal(calls, 1);
  assert.equal(a, b);
});

test("a different key, or a later window, asks again", async () => {
  simFetchOnceReset();
  let calls = 0;
  const load = async () => ++calls;
  await simFetchOnce("home:g:1", load, 0);
  await simFetchOnce("home:g:2", load, 1);
  await simFetchOnce("home:g:1", load, 10_000);
  assert.equal(calls, 3);
});

test("a failed read is not kept: the retry asks again", async () => {
  simFetchOnceReset();
  let calls = 0;
  const load = async () => {
    calls += 1;
    if (calls === 1) throw new Error("offline");
    return calls;
  };
  await assert.rejects(simFetchOnce("k", load, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(await simFetchOnce("k", load, 5), 2);
});
