// Run with: node --experimental-strip-types --test src/lib/pendingChoice.test.ts
// Same assertions as web-next/src/lib/pendingChoice.test.ts (parity).
import test from 'node:test';
import assert from 'node:assert/strict';

import { choiceToShow, pendingAfterSave, reconcileChoice, saveChoice, type ChoiceStore } from './pendingChoice.ts';

type Mode = 'light' | 'dark' | 'auto';

function fakeStore(failSaves: { on: boolean }) {
  const state = { pending: null as Mode | null, server: null as Mode | null };
  const store: ChoiceStore<Mode> = {
    readPending: () => state.pending,
    writePending: (value) => {
      state.pending = value;
    },
    clearPending: () => {
      state.pending = null;
    },
    save: async (value) => {
      if (failSaves.on) throw new Error('offline');
      state.server = value;
    },
  };
  return { state, store };
}

test("a choice not saved yet beats the server's older answer", () => {
  assert.equal(choiceToShow('light', 'dark'), 'light');
  assert.equal(choiceToShow(null, 'dark'), 'dark');
  assert.equal(choiceToShow(null, null), null);
});

test('a finished save clears only its own mark', () => {
  assert.equal(pendingAfterSave('light', 'light'), null);
  assert.equal(pendingAfterSave('dark', 'light'), 'dark');
  assert.equal(pendingAfterSave(null, 'light'), null);
});

test("a choice made offline is kept, survives the server's older answer, and is saved when the network is back", async () => {
  const offline = { on: true };
  const { state, store } = fakeStore(offline);
  state.server = 'dark';
  assert.equal(await saveChoice(store, 'light'), false);
  assert.equal(state.pending, 'light');
  assert.equal(await reconcileChoice(store, state.server), 'light');
  assert.equal(state.server, 'dark');
  offline.on = false;
  assert.equal(await reconcileChoice(store, state.server), 'light');
  // The save is sent without holding up the screen, so let it finish.
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(state.server, 'light');
  assert.equal(state.pending, null);
  assert.equal(await reconcileChoice(store, state.server), 'light');
});

test("a saved choice leaves no mark, and the server's answer is shown", async () => {
  const { state, store } = fakeStore({ on: false });
  assert.equal(await saveChoice(store, 'auto'), true);
  assert.equal(state.pending, null);
  assert.equal(await reconcileChoice(store, 'dark'), 'dark');
});

test('a newer choice made while an older save was in flight keeps its own mark', async () => {
  const { state, store } = fakeStore({ on: false });
  const first = store.save;
  store.save = async (value) => {
    state.pending = 'dark';
    return first(value);
  };
  await saveChoice(store, 'light');
  assert.equal(state.pending, 'dark');
});
