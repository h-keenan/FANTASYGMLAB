import { act, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExperienceLevelProvider, useExperienceLevel } from "./ExperienceLevelContext";
import { api } from "@/lib/api";
import { PENDING_EXPERIENCE_KEY, UNSAVED_EXPERIENCE_KEY } from "@/lib/pendingExperienceLevel";
import { applySessionUser, resetUserStorageForTests, userGet, userSet } from "@/lib/userStorage";

let mockUserId: string | null = null;

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: mockUserId ? { user: { id: mockUserId } } : null }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getDevicePreferences: vi.fn(), setExperienceLevel: vi.fn() } };
});

const prefs = (experience_level: "beginner" | "advanced" | null) =>
  ({ ok: true, ui_density: "guided", theme_mode: "dark", experience_level, experience_goal: null, last_league: null }) as never;

const seenRef: { current: ReturnType<typeof useExperienceLevel> | null } = { current: null };
const latest = () => seenRef.current as ReturnType<typeof useExperienceLevel>;
function Probe() {
  const value = useExperienceLevel();
  useEffect(() => {
    seenRef.current = value;
  });
  return null;
}
const mount = () =>
  render(
    <ExperienceLevelProvider>
      <Probe />
    </ExperienceLevelProvider>,
  );

describe("answer given before sign-in", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(api.getDevicePreferences).mockReset();
    vi.mocked(api.setExperienceLevel).mockReset().mockResolvedValue({} as never);
    mockUserId = null;
  });

  it("is kept locally while signed out, without calling the server", async () => {
    const view = mount();
    await act(async () => {
      await latest().setLevel("beginner");
    });
    expect(window.localStorage.getItem(PENDING_EXPERIENCE_KEY)).toBe("beginner");
    expect(api.setExperienceLevel).not.toHaveBeenCalled();
    view.unmount();
  });

  it("is pushed after sign-in for an unanswered account, then cleared", async () => {
    window.localStorage.setItem(PENDING_EXPERIENCE_KEY, "beginner");
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs(null));
    mockUserId = "user-1";
    mount();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalledWith("beginner"));
    await waitFor(() => expect(latest().level).toBe("beginner"));
    expect(window.localStorage.getItem(PENDING_EXPERIENCE_KEY)).toBeNull();
  });

  it("never overwrites a level the account already has", async () => {
    window.localStorage.setItem(PENDING_EXPERIENCE_KEY, "beginner");
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs("advanced"));
    mockUserId = "user-1";
    mount();
    await waitFor(() => expect(latest().level).toBe("advanced"));
    expect(api.setExperienceLevel).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(PENDING_EXPERIENCE_KEY)).toBeNull();
  });

  it("keeps the pending answer when the save fails", async () => {
    window.localStorage.setItem(PENDING_EXPERIENCE_KEY, "beginner");
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs(null));
    vi.mocked(api.setExperienceLevel).mockRejectedValue(new Error("offline"));
    mockUserId = "user-1";
    mount();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalled());
    expect(window.localStorage.getItem(PENDING_EXPERIENCE_KEY)).toBe("beginner");
  });
});


/** First-time setup: a save that fails keeps the choice, for that account only, until it is saved. */
describe("answer a signed-in account gave in setup that could not be saved", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetUserStorageForTests();
    vi.mocked(api.getDevicePreferences).mockReset();
    vi.mocked(api.setExperienceLevel).mockReset();
    mockUserId = "user-1";
    applySessionUser("user-1");
  });

  it("stays applied and is stored for this account when the save is rejected", async () => {
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs(null));
    vi.mocked(api.setExperienceLevel).mockRejectedValue(new Error("offline"));
    mount();
    await act(async () => {
      await latest().setLevel("new_to_fantasy", { setup: true });
    });
    expect(latest().level).toBe("new_to_fantasy");
    expect(userGet(UNSAVED_EXPERIENCE_KEY)).toBe("new_to_fantasy");
  });

  it("an explicit change outside setup is still put back and rejected", async () => {
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs("advanced"));
    vi.mocked(api.setExperienceLevel).mockRejectedValue(new Error("offline"));
    mount();
    await waitFor(() => expect(latest().level).toBe("advanced"));
    await act(async () => {
      await expect(latest().setLevel("beginner")).rejects.toThrow("offline");
    });
    expect(latest().level).toBe("advanced");
    expect(userGet(UNSAVED_EXPERIENCE_KEY)).toBeNull();
  });

  it("is applied and pushed on the next start, then cleared", async () => {
    userSet(UNSAVED_EXPERIENCE_KEY, "new_to_fantasy");
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs(null));
    vi.mocked(api.setExperienceLevel).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({} as never);
    const first = mount();
    await waitFor(() => expect(latest().level).toBe("new_to_fantasy"));
    expect(userGet(UNSAVED_EXPERIENCE_KEY)).toBe("new_to_fantasy");
    first.unmount();
    mount();
    await waitFor(() => expect(userGet(UNSAVED_EXPERIENCE_KEY)).toBeNull());
    expect(api.setExperienceLevel).toHaveBeenLastCalledWith("new_to_fantasy");
  });

  it("never reaches a different account that signs in on the same device", async () => {
    userSet(UNSAVED_EXPERIENCE_KEY, "new_to_fantasy");
    applySessionUser("user-2");
    mockUserId = "user-2";
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs(null));
    vi.mocked(api.setExperienceLevel).mockResolvedValue({} as never);
    mount();
    await waitFor(() => expect(api.getDevicePreferences).toHaveBeenCalled());
    expect(api.setExperienceLevel).not.toHaveBeenCalled();
    expect(latest().level).toBeNull();
    // It is still waiting for the account it belongs to.
    applySessionUser("user-1");
    expect(userGet(UNSAVED_EXPERIENCE_KEY)).toBe("new_to_fantasy");
  });

  it("a later successful choice clears it", async () => {
    userSet(UNSAVED_EXPERIENCE_KEY, "new_to_fantasy");
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs("advanced"));
    vi.mocked(api.setExperienceLevel).mockResolvedValue({} as never);
    mount();
    await waitFor(() => expect(latest().level).toBe("advanced"));
    await act(async () => {
      await latest().setLevel("beginner", { setup: true });
    });
    expect(userGet(UNSAVED_EXPERIENCE_KEY)).toBeNull();
    expect(latest().level).toBe("beginner");
  });
});
