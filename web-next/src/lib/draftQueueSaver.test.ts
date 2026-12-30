import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createQueueSaver, type QueueSaveStatus } from "./draftQueueSaver";

function deferred() {
  let resolve!: (ok: boolean) => void;
  const promise = new Promise<boolean>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function setup(maxTries = 3) {
  const sends: { ids: string[]; d: ReturnType<typeof deferred> }[] = [];
  const statuses: QueueSaveStatus[] = [];
  const saver = createQueueSaver({
    send: (ids) => {
      const d = deferred();
      sends.push({ ids, d });
      return d.promise;
    },
    onStatus: (s) => statuses.push(s),
    maxTries,
  });
  return { sends, statuses, saver };
}

describe("draft queue saver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends one save at a time, the newest queue last, and a late older answer never marks the newer queue saved", async () => {
    const { sends, saver } = setup();
    saver.markSaved([]);
    saver.request(["a"]);
    await vi.advanceTimersByTimeAsync(500);
    expect(sends).toHaveLength(1);
    saver.request(["a", "b"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(sends).toHaveLength(1); // still waiting for the first answer
    sends[0].d.resolve(true); // the older answer arrives late
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.hasUnsaved()).toBe(true);
    expect(saver.status()).toBe("saving");
    await vi.advanceTimersByTimeAsync(500);
    expect(sends.map((s) => s.ids.join(","))).toEqual(["a", "a,b"]);
    sends[1].d.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.hasUnsaved()).toBe(false);
    expect(saver.status()).toBe("saved");
  });

  it("tries a bounded number of times, then reports failed, and Retry sends again", async () => {
    const { sends, saver } = setup(3);
    saver.markSaved([]);
    saver.request(["a"]);
    for (let i = 0; i < 3; i += 1) {
      await vi.advanceTimersByTimeAsync(5000);
      sends[i].d.resolve(false);
      await vi.advanceTimersByTimeAsync(0);
    }
    await vi.advanceTimersByTimeAsync(60000);
    expect(sends).toHaveLength(3);
    expect(saver.status()).toBe("failed");
    saver.retry();
    expect(sends).toHaveLength(4);
    sends[3].d.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.status()).toBe("saved");
  });

  it("an edit after a failed answer starts over with the newest queue", async () => {
    const { sends, saver } = setup();
    saver.markSaved([]);
    saver.request(["a"]);
    await vi.advanceTimersByTimeAsync(500);
    saver.request(["b"]);
    sends[0].d.resolve(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(sends[1].ids).toEqual(["b"]);
  });

  it("editing back to the saved queue cancels the pending save", async () => {
    const { sends, saver } = setup();
    saver.markSaved(["a"]);
    saver.request(["a", "b"]);
    saver.request(["a"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sends).toHaveLength(0);
    expect(saver.status()).toBe("saved");
  });

  it("dispose clears timers and ignores a late answer", async () => {
    const { sends, statuses, saver } = setup();
    saver.markSaved([]);
    saver.request(["a"]);
    await vi.advanceTimersByTimeAsync(500);
    saver.dispose();
    const before = statuses.length;
    sends[0].d.resolve(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(sends).toHaveLength(1);
    expect(statuses).toHaveLength(before);
  });
});
