import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PushKeepPrompt } from "./PushKeepPrompt";
import { applySessionUser, resetUserStorageForTests } from "@/lib/userStorage";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
  auth: { session: { user: { id: "u1" } } as unknown, loading: false },
}));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/api", () => ({
  api: {
    getPushPreferences: () => mocks.get(),
    updatePushPreference: (category: string, enabled: boolean) => mocks.update(category, enabled),
  },
}));

function openFromPush(category: string) {
  window.history.replaceState(null, "", `/dashboard/L1?push=${category}`);
}

describe("PushKeepPrompt", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetUserStorageForTests();
    applySessionUser("u1");
    mocks.get.mockReset().mockResolvedValue({ ok: true, categories: { injury: true, lineup_lock: false } });
    mocks.update.mockReset().mockResolvedValue({ ok: true });
    mocks.auth = { session: { user: { id: "u1" } }, loading: false };
  });

  it("asks for the tapped alert type, strips the param, and Turn off flips that preference", async () => {
    openFromPush("injury");
    render(<PushKeepPrompt />);
    expect(await screen.findByText("Keep getting injury alerts?")).toBeTruthy();
    expect(window.location.search).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("injury", false));
    await waitFor(() => expect(screen.queryByText("Keep getting injury alerts?")).toBeNull());
  });

  it("Keep them closes without changing anything", async () => {
    openFromPush("injury");
    render(<PushKeepPrompt />);
    fireEvent.click(await screen.findByRole("button", { name: "Keep them" }));
    expect(mocks.update).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("Keep getting injury alerts?")).toBeNull());
  });

  it("shows at most once per alert type per day on this device", async () => {
    openFromPush("injury");
    const first = render(<PushKeepPrompt />);
    await screen.findByText("Keep getting injury alerts?");
    first.unmount();
    openFromPush("injury");
    render(<PushKeepPrompt />);
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Keep getting injury alerts?")).toBeNull();
  });

  it("stays hidden when that alert type is already turned off", async () => {
    openFromPush("lineup_lock");
    render(<PushKeepPrompt />);
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(screen.queryByTestId("push-keep-prompt")).toBeNull();
  });
});
