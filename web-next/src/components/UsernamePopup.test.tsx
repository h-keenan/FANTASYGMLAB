import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UsernameGateProvider, useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";

const auth = vi.hoisted(() => ({ now: { session: { user: { id: "u1" } } as unknown, isGuest: false, loading: false } }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth.now }));
vi.mock("@/components/SignInForm", () => ({ SignInForm: () => <p>sign-in form</p> }));
vi.mock("@/lib/api", () => ({
  api: {
    getMyUsername: vi.fn(),
    getUsernameSuggestions: vi.fn(),
    checkUsername: vi.fn(),
    setUsername: vi.fn(),
  },
}));

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

function Join({ action }: { action: () => void }) {
  const requireUsername = useRequireUsername();
  return <button onClick={() => void requireUsername(action, "Save and join")}>Join league</button>;
}

function open(action = vi.fn()) {
  render(
    <UsernameGateProvider>
      <Join action={action} />
    </UsernameGateProvider>,
  );
  return action;
}

async function typeName(name: string) {
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: name } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(450);
  });
}

describe("the username popup and its gate", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.now = { session: { user: { id: "u1" } }, isGuest: false, loading: false };
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.getUsernameSuggestions.mockResolvedValue({ ok: true, suggestions: ["swiftfalcon", "quietmaple", "boldgrove"] });
  });
  afterEach(() => vi.useRealTimers());

  it("flag off: the action runs and nothing is ever shown", async () => {
    mocked.getMyUsername.mockResolvedValue(null);
    const action = open();
    fireEvent.click(screen.getByText("Join league"));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Pick a username")).toBeNull();
  });

  it.each([
    ["a guest", { session: { user: { id: "g1" } }, isGuest: true, loading: false }],
    ["a signed-out visitor", { session: null, isGuest: false, loading: false }],
  ])("%s creates an account first, and only then picks a username", async (_who, before) => {
    auth.now = before;
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: true });
    const action = vi.fn();
    const page = () => <UsernameGateProvider><Join action={action} /></UsernameGateProvider>;
    const view = render(page());
    fireEvent.click(screen.getByText("Join league"));
    expect(await screen.findByText("Create a free account")).toBeTruthy();
    expect(screen.queryByText("Pick a username")).toBeNull();
    auth.now = { session: { user: { id: "g1" } }, isGuest: false, loading: false };
    view.rerender(page());
    expect(await screen.findByText("Pick a username")).toBeTruthy();
    expect(screen.queryByText("Create a free account")).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });

  it("closing the account step cancels the action quietly", async () => {
    auth.now = { session: null, isGuest: false, loading: false };
    const action = open();
    fireEvent.click(screen.getByText("Join league"));
    await screen.findByText("Create a free account");
    // The sheet takes the keyboard just after it appears; a key pressed before that goes to the page behind it.
    await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("Create a free account")).toBeNull());
    expect(action).not.toHaveBeenCalled();
    expect(mocked.getMyUsername).not.toHaveBeenCalled();
  });

  it("a person who has a username is not asked", async () => {
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: false });
    const action = open();
    fireEvent.click(screen.getByText("Join league"));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Pick a username")).toBeNull();
  });

  it("asks first, shows ideas, checks after typing stops, saves, then runs the action once", async () => {
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: true });
    mocked.checkUsername.mockResolvedValue({ ok: true, available: true, username: "MapleRidge" });
    mocked.setUsername.mockResolvedValue({ ok: true, username: "MapleRidge" });
    const action = open();
    fireEvent.click(screen.getByText("Join league"));
    expect(await screen.findByText("Pick a username")).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
    expect(await screen.findByText("@swiftfalcon")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save and join" });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "MapleRidge" } });
    expect(mocked.checkUsername).not.toHaveBeenCalled(); // never per key
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    expect(mocked.checkUsername).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("@MapleRidge is free")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save and join" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(mocked.setUsername).toHaveBeenCalledWith("MapleRidge");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("closing cancels the action quietly", async () => {
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: true });
    const action = open();
    fireEvent.click(screen.getByText("Join league"));
    await screen.findByText("Pick a username");
    fireEvent.keyDown(screen.getByLabelText("Username"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("Pick a username")).toBeNull());
    expect(action).not.toHaveBeenCalled();
    expect(mocked.setUsername).not.toHaveBeenCalled();
  });

  it("a stale answer never replaces a newer one", async () => {
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: true });
    let late: (v: unknown) => void = () => undefined;
    mocked.checkUsername
      .mockImplementationOnce(() => new Promise((r) => { late = r; }))
      .mockResolvedValueOnce({ ok: true, available: false, reason: "taken", message: "That name is taken.", suggestions: ["sunnyoak"] });
    open();
    fireEvent.click(screen.getByText("Join league"));
    await screen.findByText("Pick a username");
    await typeName("first_name");
    await typeName("second_name");
    expect(await screen.findByText("That name is taken.")).toBeInTheDocument();
    await act(async () => late({ ok: true, available: true, username: "first_name" }));
    expect(screen.queryByText("@first_name is free")).toBeNull();
    expect(screen.getByText("That name is taken.")).toBeInTheDocument();
    expect(screen.getByText("@sunnyoak")).toBeInTheDocument();
  });

  it("taken at the moment of saving: says so in place and keeps what was typed", async () => {
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: true });
    mocked.checkUsername.mockResolvedValue({ ok: true, available: true, username: "MapleRidge" });
    mocked.setUsername.mockResolvedValue({ ok: false, reason: "taken" });
    const action = open();
    fireEvent.click(screen.getByText("Join league"));
    await screen.findByText("Pick a username");
    await typeName("MapleRidge");
    await screen.findByText("@MapleRidge is free");
    fireEvent.click(screen.getByRole("button", { name: "Save and join" }));
    expect(await screen.findByText("That name was just taken. Pick another.")).toBeInTheDocument();
    expect((screen.getByLabelText("Username") as HTMLInputElement).value).toBe("MapleRidge");
    expect(action).not.toHaveBeenCalled();
  });

  it("a failed save shows an error in place and the action does not run", async () => {
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: true });
    mocked.checkUsername.mockResolvedValue({ ok: true, available: true, username: "MapleRidge" });
    mocked.setUsername.mockRejectedValue(new Error("network"));
    const action = open();
    fireEvent.click(screen.getByText("Join league"));
    await screen.findByText("Pick a username");
    await typeName("MapleRidge");
    await screen.findByText("@MapleRidge is free");
    fireEvent.click(screen.getByRole("button", { name: "Save and join" }));
    expect(await screen.findByText("Could not save that username. Try again.")).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
  });

  it("the result of the check is in a live region", async () => {
    mocked.getMyUsername.mockResolvedValue({ ok: true, needs_username: true });
    open();
    fireEvent.click(screen.getByText("Join league"));
    await screen.findByText("Pick a username");
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  });
});
