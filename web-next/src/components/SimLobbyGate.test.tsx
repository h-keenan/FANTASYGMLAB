import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ session: null as unknown }));
const nav = vi.hoisted(() => ({ path: "/sim-lobby/new", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
vi.mock("@/lib/useAppRouter", () => ({ useRouter: () => ({ push: nav.push }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: auth.session, loading: false }) }));

import { SimLobbyGate } from "@/components/SimLobbyGate";
import { FRIEND_CREATE_WEB_PATH } from "@/lib/friendLeagues";
import { returnPathNeedsNoLeague, readProtectedReturnPath } from "@/lib/protectedRouteReturn";

describe("starting a friends league while signed out (the how to play step and the old /friends/new link both end here)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, "", FRIEND_CREATE_WEB_PATH);
    auth.session = null;
    nav.path = "/sim-lobby/new";
    nav.push.mockClear();
  });

  it("asks for sign-in and remembers the create page, which even a brand-new account is sent back to", () => {
    render(<SimLobbyGate><p>create page</p></SimLobbyGate>);
    expect(screen.queryByText("create page")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Log in" }));
    const stored = readProtectedReturnPath(window.localStorage);
    expect(stored).toBe("/sim-lobby/new");
    expect(returnPathNeedsNoLeague(stored)).toBe(true);
  });

  it("a friend's code works before logging in: it opens the invite page", () => {
    nav.path = "/sim-lobby";
    render(<SimLobbyGate><p>hub</p></SimLobbyGate>);
    fireEvent.change(screen.getByLabelText("Have a friend's code?"), { target: { value: "k7qx2m" } });
    fireEvent.click(screen.getByRole("button", { name: "Find league" }));
    expect(nav.push).toHaveBeenCalledWith("/join/K7QX2M");
  });

  it("shows the create page itself once there is a session (a guest or a full account)", () => {
    auth.session = { user: { id: "u" } };
    render(<SimLobbyGate><p>create page</p></SimLobbyGate>);
    expect(screen.getByText("create page")).toBeInTheDocument();
  });
});
