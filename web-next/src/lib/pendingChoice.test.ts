import { describe, expect, it } from "vitest";

import { choiceToShow, pendingAfterSave, reconcileChoice, saveChoice, type ChoiceStore } from "./pendingChoice";

type Mode = "light" | "dark" | "auto";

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
      if (failSaves.on) throw new Error("offline");
      state.server = value;
    },
  };
  return { state, store };
}

describe("pendingChoice", () => {
  it("a choice not saved yet beats the server's older answer", () => {
    expect(choiceToShow("light", "dark")).toBe("light");
    expect(choiceToShow(null, "dark")).toBe("dark");
    expect(choiceToShow(null, null)).toBeNull();
  });

  it("a finished save clears only its own mark", () => {
    expect(pendingAfterSave("light", "light")).toBeNull();
    expect(pendingAfterSave("dark", "light")).toBe("dark");
    expect(pendingAfterSave(null, "light")).toBeNull();
  });

  it("a choice made offline is kept, survives the server's older answer, and is saved when the network is back", async () => {
    const offline = { on: true };
    const { state, store } = fakeStore(offline);
    state.server = "dark";
    expect(await saveChoice(store, "light")).toBe(false);
    expect(state.pending).toBe("light");
    // Next load: the server still says dark, the person's light stays.
    expect(await reconcileChoice(store, state.server)).toBe("light");
    expect(state.server).toBe("dark");
    // Network back: the next load saves it and unmarks it.
    offline.on = false;
    expect(await reconcileChoice(store, state.server)).toBe("light");
    // The save is sent without holding up the screen, so let it finish.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state.server).toBe("light");
    expect(state.pending).toBeNull();
    expect(await reconcileChoice(store, state.server)).toBe("light");
  });

  it("a saved choice leaves no mark, and the server's answer is shown", async () => {
    const { state, store } = fakeStore({ on: false });
    expect(await saveChoice(store, "auto")).toBe(true);
    expect(state.pending).toBeNull();
    expect(await reconcileChoice(store, "dark")).toBe("dark");
  });

  it("a newer choice made while an older save was in flight keeps its own mark", async () => {
    const { state, store } = fakeStore({ on: false });
    const first = store.save;
    store.save = async (value) => {
      state.pending = "dark"; // the person chose again while this save was out
      return first(value);
    };
    await saveChoice(store, "light");
    expect(state.pending).toBe("dark");
  });
});
