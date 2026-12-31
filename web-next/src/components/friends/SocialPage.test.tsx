import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }), useParams: () => ({}), useSearchParams: () => new URLSearchParams(), usePathname: () => "/friends" }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u" } }, signInAsGuest: vi.fn(), loading: false }) }));
vi.mock("@/context/UsernameGateContext", () => ({ useRequireUsername: () => async (action: () => unknown) => ({ ran: true, value: await action() }) }));
vi.mock("@/components/CommunityTab", () => ({ CommunityTab: () => <div data-testid="community-tab" /> }));
vi.mock("@/components/friends/SocialChats", () => ({ SocialChats: () => <div data-testid="chats-tab" /> }));
const mocks = vi.hoisted(() => ({ getFriendsPage: vi.fn(), getFriendsCount: vi.fn(), getFriendSuggestions: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { SocialPage } from "./SocialPage";
import { resetSharedCount } from "./useFriends";
import { friendsPage } from "@/lib/simFriendsFixtures";

describe("the Social page when the friend count cannot be read", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSharedCount();
    mocks.getFriendsPage.mockResolvedValue(friendsPage());
    mocks.getFriendSuggestions.mockResolvedValue({ ok: true, reason: "", suggestions: [] });
  });

  it("keeps the Friends and Chats tabs after a server error on the count", async () => {
    mocks.getFriendsCount.mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    render(<SocialPage />);
    await waitFor(() => expect(mocks.getFriendsCount).toHaveBeenCalled());
    expect(await screen.findByRole("tab", { name: /^Friends/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^Chats/ })).toBeInTheDocument();
  });

  it("takes the tabs away only when friends are switched off", async () => {
    mocks.getFriendsCount.mockRejectedValue(Object.assign(new Error("gone"), { status: 404 }));
    render(<SocialPage />);
    await waitFor(() => expect(mocks.getFriendsCount).toHaveBeenCalled());
    expect(await screen.findByTestId("community-tab")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /^Chats/ })).toBeNull();
  });
});
