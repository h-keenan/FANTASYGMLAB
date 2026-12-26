import { describe, expect, it } from "vitest";

import { claimKeepPrompt, keepPromptPrefKey, keepPromptTitle, localDayKey } from "./pushKeepPrompt";
import type { PushCategory } from "./api";

function harness(opts: { categories?: Partial<Record<PushCategory, boolean>>; shown?: Record<string, string>; fail?: boolean } = {}) {
  const shown: Record<string, string> = { ...(opts.shown ?? {}) };
  return {
    shown,
    deps: (category: unknown, now: Date) => ({
      category,
      now,
      loadCategories: async () => {
        if (opts.fail) throw new Error("offline");
        return opts.categories ?? { injury: true, waiver_reminder: true, lineup_lock: true };
      },
      readShownDay: async (key: PushCategory) => shown[key] ?? null,
      writeShownDay: async (key: PushCategory, day: string) => {
        shown[key] = day;
      },
    }),
  };
}

const MORNING = new Date(2026, 11, 25, 8, 0);
const EVENING = new Date(2026, 11, 25, 21, 0);
const NEXT_DAY = new Date(2026, 11, 26, 8, 0);

describe("pushKeepPrompt", () => {
  it("maps payload categories to the preference key the settings toggles use", () => {
    expect(keepPromptPrefKey("waiver_steal")).toBe("waiver_reminder");
    expect(keepPromptPrefKey("gm_stance_reminder")).toBe("team_situation");
    expect(keepPromptPrefKey("injury")).toBe("injury");
    expect(keepPromptPrefKey("nope")).toBeNull();
    expect(keepPromptPrefKey(undefined)).toBeNull();
    expect(keepPromptTitle("injury")).toBe("Keep getting injury alerts?");
  });

  it("shows once per alert type per day, then again the next day", async () => {
    const h = harness();
    expect(await claimKeepPrompt(h.deps("injury", MORNING))).toBe("injury");
    expect(await claimKeepPrompt(h.deps("injury", EVENING))).toBeNull();
    expect(await claimKeepPrompt(h.deps("lineup_lock", EVENING))).toBe("lineup_lock");
    expect(await claimKeepPrompt(h.deps("injury", NEXT_DAY))).toBe("injury");
  });

  it("shares the daily slot between categories that share one toggle", async () => {
    const h = harness();
    expect(await claimKeepPrompt(h.deps("waiver_steal", MORNING))).toBe("waiver_reminder");
    expect(await claimKeepPrompt(h.deps("waiver_reminder", EVENING))).toBeNull();
  });

  it("hides the prompt when that type is already off and does not burn the day", async () => {
    const h = harness({ categories: { injury: false } });
    expect(await claimKeepPrompt(h.deps("injury", MORNING))).toBeNull();
    expect(h.shown).toEqual({});
  });

  it("hides the prompt when preferences cannot be read", async () => {
    const h = harness({ fail: true });
    expect(await claimKeepPrompt(h.deps("injury", MORNING))).toBeNull();
  });

  it("formats the local day", () => {
    expect(localDayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
