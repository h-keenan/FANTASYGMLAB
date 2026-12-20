import assert from "node:assert/strict";
import test from "node:test";

import { createNestedLayerHost } from "./nestedLayers.ts";
import { createOverlayStack } from "./overlayStack.ts";

// An owner of a nested pop-up: `open` is its own state, mirrored into the host the way SheetModal does.
function owner(host: ReturnType<typeof createNestedLayerHost>, id: string) {
  const o = { open: false, closes: 0 };
  const sync = () => (o.open ? host.set({ id, node: id, close: () => { o.closes += 1; o.open = false; sync(); } }) : host.remove(id));
  return { o, show: () => { o.open = true; sync(); }, hide: () => { o.open = false; sync(); } };
}

test("open adds a layer and the parent stays", () => {
  const host = createNestedLayerHost();
  const a = owner(host, "a");
  a.show();
  assert.deepEqual(host.layers().map((l) => l.id), ["a"]);
});

test("close removes the layer", () => {
  const host = createNestedLayerHost();
  const a = owner(host, "a");
  a.show();
  a.hide();
  assert.equal(host.layers().length, 0);
});

test("reopen works any number of times with no leftover layer", () => {
  const host = createNestedLayerHost();
  const a = owner(host, "a");
  for (let i = 0; i < 5; i += 1) {
    a.show();
    assert.equal(host.layers().length, 1);
    a.hide();
    assert.equal(host.layers().length, 0);
  }
});

test("re-setting the same layer keeps its place and does not notify when unchanged", () => {
  const host = createNestedLayerHost();
  let hits = 0;
  host.subscribe(() => (hits += 1));
  const close = () => {};
  host.set({ id: "a", node: 1, close });
  host.set({ id: "b", node: 1, close });
  host.set({ id: "a", node: 1, close });
  assert.equal(hits, 2);
  host.set({ id: "a", node: 2, close });
  assert.deepEqual(host.layers().map((l) => l.id), ["a", "b"]);
});

test("closing the parent while a child is open drops every layer", () => {
  const host = createNestedLayerHost();
  owner(host, "a").show();
  owner(host, "b").show();
  host.clear();
  assert.equal(host.layers().length, 0);
  // and the host can be reused when it opens again
  const c = owner(host, "c");
  c.show();
  assert.equal(host.layers().length, 1);
});

test("Android back closes the newest layer first, then the host", () => {
  const host = createNestedLayerHost();
  const a = owner(host, "a");
  const b = owner(host, "b");
  a.show();
  b.show();
  let hostClosed = 0;
  assert.equal(host.back(() => (hostClosed += 1)), "layer");
  assert.equal(b.o.closes, 1);
  assert.equal(a.o.closes, 0);
  assert.equal(hostClosed, 0);
  assert.equal(host.back(() => (hostClosed += 1)), "layer");
  assert.equal(a.o.closes, 1);
  assert.equal(host.back(() => (hostClosed += 1)), "host");
  assert.equal(hostClosed, 1);
});

test("a nested pop-up registered as a dialog never hides its host (the old loop)", () => {
  const stack = createOverlayStack();
  stack.open({ id: "host", kind: "sheet", title: "Quick view", dismiss: () => {} });
  stack.open({ id: "child", kind: "dialog", title: "Legend", dismiss: () => {} });
  assert.equal(stack.isHidden("host"), false);
  stack.close("child");
  assert.equal(stack.isHidden("host"), false);
  // reopen: still not hidden, size stable
  stack.open({ id: "child", kind: "dialog", title: "Legend", dismiss: () => {} });
  assert.equal(stack.isHidden("host"), false);
  assert.equal(stack.size(), 2);
});
