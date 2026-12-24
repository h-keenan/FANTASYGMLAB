import { act, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExperienceLevelProvider, useExperienceLevel } from "./ExperienceLevelContext";
import { api } from "@/lib/api";
import { PENDING_EXPERIENCE_KEY } from "@/lib/pendingExperienceLevel";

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
