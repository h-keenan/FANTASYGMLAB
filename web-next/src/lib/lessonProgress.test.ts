import { describe, expect, it, vi } from "vitest";

import { createLessonSaver } from "./lessonProgress";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createLessonSaver", () => {
  it("saves on the first pick and never again once it went through", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createLessonSaver(save, vi.fn());
    saver.onPick();
    await flush();
    saver.onPick();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("does not send a second save while one is in flight", () => {
    const save = vi.fn().mockReturnValue(new Promise(() => {}));
    const saver = createLessonSaver(save, vi.fn());
    saver.onPick();
    saver.onPick();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("says a failed save failed and really retries on the next pick, clearing the notice", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(undefined);
    const failed = vi.fn();
    const saver = createLessonSaver(save, failed);
    saver.onPick();
    await flush();
    expect(failed).toHaveBeenLastCalledWith(true);
    saver.onPick();
    expect(failed).toHaveBeenLastCalledWith(false);
    await flush();
    expect(save).toHaveBeenCalledTimes(2);
    saver.onPick();
    expect(save).toHaveBeenCalledTimes(2);
  });
});
