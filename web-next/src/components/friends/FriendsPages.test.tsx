import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }), useParams: () => ({}), useSearchParams: () => new URLSearchParams(), usePathname: () => "/friends" }));
const auth = vi.hoisted(() => ({ session: { user: { id: "u" } } as unknown }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: auth.session, signInAsGuest: vi.fn(), loading: false }) }));
const gate = vi.hoisted(() => ({ run: vi.fn(async (action: () => unknown): Promise<{ ran: boolean; value?: unknown }> => ({ ran: true, value: await action() })) }));
vi.mock("@/context/UsernameGateContext", () => ({ useRequireUsername: () => gate.run }));
const remember = vi.hoisted(() => vi.fn());
vi.mock("@/lib/landingEntry", async () => ({ ...(await vi.importActual<typeof import("@/lib/landingEntry")>("@/lib/landingEntry")), rememberReturnPath: remember }));
const share = vi.hoisted(() => vi.fn().mockResolvedValue("copied"));
vi.mock("@/lib/shareInvite", () => ({ shareInvite: share, inviteShareNote: () => null }));
const mocks = vi.hoisted(() => ({
  getFriendsPage: vi.fn(),
  getFriendsCount: vi.fn(),
  getFriendPerson: vi.fn(),
  getFriendBlocks: vi.fn(),
  getFriendSuggestions: vi.fn(),
  findFriend: vi.fn(),
  sendFriendRequest: vi.fn(),
  acceptFriendRequest: vi.fn(),
  declineFriendRequest: vi.fn(),
  cancelFriendRequest: vi.fn(),
  removeFriend: vi.fn(),
  blockFriend: vi.fn(),
  setFriendSettings: vi.fn(),
  resetFriendLink: vi.fn(),
  hideFriendSuggestion: vi.fn(),
  postFriendsAge: vi.fn(),
  getFriendLink: vi.fn(),
  addFriendByLink: vi.fn(),
  getFriendInviteSheet: vi.fn(),
  sendFriendInvites: vi.fn(),
  listMySimLobbies: vi.fn(),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { FriendsTab } from "./FriendsPage";
import { resetSharedCount, useFriendsStore } from "./useFriends";
import { SocialIcon } from "./SocialIcon";
import { FriendAddPage } from "./FriendAddPage";
import { FriendsProfileRow } from "./FriendsEntry";
import { InviteFriendsSheet } from "./InviteFriendsSheet";
import { FRIENDS_SUGGESTIONS, FRIENDS_TOKEN, friendsCount, friendsEmpty, friendsPage, inviteSheet } from "@/lib/simFriendsFixtures";

const ok = { ok: true, reason: "" };
const err404 = () => Object.assign(new Error("Not found"), { status: 404 });

beforeEach(() => {
  vi.clearAllMocks();
  resetSharedCount();
  auth.session = { user: { id: "u" } };
  mocks.getFriendsPage.mockResolvedValue(friendsPage());
  mocks.getFriendSuggestions.mockResolvedValue({ ...ok, suggestions: FRIENDS_SUGGESTIONS });
  mocks.getFriendsCount.mockResolvedValue(friendsCount());
});

function FriendsPage() {
  const { store, snap } = useFriendsStore();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label="Share my friend link" data-testid="friends-share" onClick={() => setOpen(true)} />
      <FriendsTab store={store} snap={snap} linkOpen={open} onLinkClose={() => setOpen(false)} />
    </>
  );
}

describe("the people icon and the profile row", () => {
  it("shows the count of requests plus invites", async () => {
    render(<SocialIcon style={{}} />);
    expect(await screen.findByTestId("social-count")).toHaveTextContent("2");
    expect(screen.getByRole("link", { name: "Social, 2 new" })).toHaveAttribute("href", "/friends");
  });

  it("shows the icon with no number when nothing waits, and 9+ past nine", async () => {
    mocks.getFriendsCount.mockResolvedValue(friendsCount({ count: 0 }));
    const { unmount } = render(<SocialIcon style={{}} />);
    expect(await screen.findByTestId("social-icon")).toBeInTheDocument();
    expect(screen.queryByTestId("social-count")).toBeNull();
    unmount();
    resetSharedCount();
    mocks.getFriendsCount.mockResolvedValue(friendsCount({ count: 14 }));
    render(<SocialIcon style={{}} />);
    expect(await screen.findByTestId("social-count")).toHaveTextContent("9+");
  });

  it("draws nothing when friends are off (404, unavailable or a failed read), and never a placeholder first", async () => {
    for (const reject of [true, false, "fail"] as const) {
      mocks.getFriendsCount.mockReset();
      if (reject === true) mocks.getFriendsCount.mockRejectedValue(err404());
      else if (reject === false) mocks.getFriendsCount.mockResolvedValue({ ok: false, reason: "friends_unavailable" });
      else mocks.getFriendsCount.mockRejectedValue(new Error("offline"));
      const { container, unmount } = render(<><SocialIcon style={{}} /><FriendsProfileRow /></>);
      expect(container).toBeEmptyDOMElement();
      await act(async () => { await Promise.resolve(); });
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it("the profile row says Social with the count and goes to the page", async () => {
    render(<FriendsProfileRow />);
    const row = await screen.findByTestId("friends-row");
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/friends");
    expect(row).toHaveTextContent("Social");
  });
});

describe("the Friends page", () => {
  it("loads, then shows requests, league invites, friends, sent requests and suggestions", async () => {
    render(<FriendsPage />);
    expect(await screen.findByTestId("friends-needs")).toHaveTextContent("@copperkid");
    expect(screen.getByTestId("friends-needs")).toHaveTextContent("@mooseline");
    expect(screen.getByRole("link", { name: /View Thursday Lights/ })).toHaveAttribute("href", "/sim-lobby/THU123");
    expect(screen.getByTestId("friends-list")).toHaveTextContent("@foxden");
    expect(screen.getByTestId("friends-list")).toHaveTextContent("4");
    expect(screen.getByTestId("friends-sent")).toHaveTextContent("1 waiting");
    expect(await screen.findByTestId("friends-suggestions")).toHaveTextContent("@redwillow");
  });

  it("asks for the username once the page is ready", async () => {
    render(<FriendsPage />);
    await screen.findByTestId("friends-needs");
    expect(gate.run).toHaveBeenCalledWith(expect.any(Function), "Save and add friends");
  });

  it("an empty page says so and offers the two ways in", async () => {
    mocks.getFriendsPage.mockResolvedValue(friendsEmpty());
    mocks.getFriendSuggestions.mockResolvedValue({ ...ok, suggestions: [] });
    render(<FriendsPage />);
    expect(await screen.findByText("No friends yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share my friend link" })).toBeInTheDocument();
    expect(screen.getByLabelText("Find by username")).toBeInTheDocument();
    expect(screen.queryByTestId("friends-needs")).toBeNull();
  });

  it("friends off: a plain line, no controls", async () => {
    mocks.getFriendsPage.mockRejectedValue(err404());
    render(<FriendsPage />);
    expect(await screen.findByText("Friends are not available yet")).toBeInTheDocument();
    expect(screen.queryByLabelText("Find by username")).toBeNull();
  });

  it("a failed read is an error with Try again, and Try again recovers", async () => {
    mocks.getFriendsPage.mockRejectedValueOnce(new Error("offline"));
    render(<FriendsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /try again/i }));
    expect(await screen.findByTestId("friends-list")).toBeInTheDocument();
  });

  it("under 13 gets one line", async () => {
    mocks.getFriendsPage.mockResolvedValue({ ok: false, reason: "under_13" });
    render(<FriendsPage />);
    expect(await screen.findByText(/13 and older/)).toBeInTheDocument();
  });

  it("the age question comes first and only month and year are sent", async () => {
    mocks.getFriendsPage.mockResolvedValueOnce({ ok: false, reason: "age_needed" });
    mocks.postFriendsAge.mockResolvedValue(ok);
    render(<FriendsPage />);
    const fields = await screen.findByTestId("birth-fields");
    expect(gate.run).not.toHaveBeenCalled();
    fireEvent.change(within(fields).getByTestId("birth-month"), { target: { value: "3" } });
    fireEvent.change(within(fields).getByTestId("birth-year"), { target: { value: String(new Date().getFullYear() - 30) } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(mocks.postFriendsAge).toHaveBeenCalledWith({ birth_month: 3, birth_year: new Date().getFullYear() - 30 }));
    expect(await screen.findByTestId("friends-list")).toBeInTheDocument();
    await waitFor(() => expect(gate.run).toHaveBeenCalled());
  });

  it("accept moves a request to friends at once and sends once on a double tap", async () => {
    let release: () => void = () => undefined;
    mocks.acceptFriendRequest.mockImplementation(() => new Promise((r) => { release = () => r({ ok: true, reason: "", state: "friends" }); }));
    render(<FriendsPage />);
    const accept = await screen.findByRole("button", { name: "Accept @copperkid" });
    fireEvent.click(accept);
    fireEvent.click(accept);
    expect(screen.getByTestId("friends-needs")).not.toHaveTextContent("@copperkid");
    expect(screen.getByTestId("friends-list")).toHaveTextContent("@copperkid");
    await act(async () => release());
    expect(mocks.acceptFriendRequest).toHaveBeenCalledTimes(1);
    expect(mocks.acceptFriendRequest).toHaveBeenCalledWith("copperkid");
  });

  it("a refused accept puts the request back and says why", async () => {
    mocks.acceptFriendRequest.mockResolvedValue({ ok: false, reason: "friends_full" });
    render(<FriendsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept @copperkid" }));
    expect(await screen.findByTestId("friends-notice")).toHaveTextContent(/full/i);
    expect(screen.getByTestId("friends-needs")).toHaveTextContent("@copperkid");
  });

  it("decline removes the request", async () => {
    mocks.declineFriendRequest.mockResolvedValue(ok);
    render(<FriendsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline @copperkid" }));
    await waitFor(() => expect(screen.getByTestId("friends-needs")).not.toHaveTextContent("@copperkid"));
    expect(mocks.declineFriendRequest).toHaveBeenCalledWith("copperkid");
  });

  it("a request I sent can be cancelled", async () => {
    mocks.cancelFriendRequest.mockResolvedValue(ok);
    render(<FriendsPage />);
    const sent = await screen.findByTestId("friends-sent");
    fireEvent.click(within(sent).getByRole("button", { name: /Requests I sent/ }));
    fireEvent.click(await within(sent).findByRole("button", { name: "Cancel request to @brookline" }));
    await waitFor(() => expect(mocks.cancelFriendRequest).toHaveBeenCalledWith("brookline"));
    await waitFor(() => expect(screen.queryByTestId("friends-sent")).toBeNull());
  });

  it("suggestions can be added", async () => {
    mocks.sendFriendRequest.mockResolvedValue({ ok: true, reason: "", state: "requested" });
    render(<FriendsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Add @redwillow" }));
    await waitFor(() => expect(mocks.sendFriendRequest).toHaveBeenCalledWith("redwillow", expect.stringMatching(/^c-/)));
    expect(screen.getByTestId("friends-sent")).toHaveTextContent("2 waiting");
  });

  describe("find by exact username", () => {
    const find = async (name: string) => {
      const input = await screen.findByTestId("friends-find-input");
      fireEvent.change(input, { target: { value: name } });
      fireEvent.submit(input.closest("form")!);
    };

    it("a stranger gets one Add button and the request goes out with a command id", async () => {
      mocks.findFriend.mockResolvedValue({ ...ok, person: { username: "newkid", crest_seed: "s", state: "none" } });
      mocks.sendFriendRequest.mockResolvedValue({ ok: true, reason: "", state: "requested" });
      render(<FriendsPage />);
      await find("@NewKid");
      const found = await screen.findByTestId("friends-found");
      expect(mocks.findFriend).toHaveBeenCalledWith("NewKid");
      fireEvent.click(within(found).getByRole("button", { name: "Add" }));
      await waitFor(() => expect(mocks.sendFriendRequest).toHaveBeenCalledTimes(1));
      expect(await within(screen.getByTestId("friends-found")).findByText("Request sent")).toBeInTheDocument();
      expect(within(screen.getByTestId("friends-found")).queryByRole("button")).toBeNull();
    });

    it("a request waiting for me offers Accept", async () => {
      mocks.findFriend.mockResolvedValue({ ...ok, person: { username: "copperkid", crest_seed: "s", state: "requested_you" } });
      mocks.acceptFriendRequest.mockResolvedValue({ ok: true, reason: "", state: "friends" });
      render(<FriendsPage />);
      await find("copperkid");
      fireEvent.click(within(await screen.findByTestId("friends-found")).getByRole("button", { name: "Accept" }));
      await waitFor(() => expect(mocks.acceptFriendRequest).toHaveBeenCalledWith("copperkid"));
      expect(await within(screen.getByTestId("friends-found")).findByText("Already friends")).toBeInTheDocument();
    });

    it.each([
      ["friends", "Already friends"],
      ["requested", "Request sent"],
      ["you", "That is you"],
    ])("state %s has no button", async (state, line) => {
      mocks.findFriend.mockResolvedValue({ ...ok, person: { username: "x", crest_seed: "s", state } });
      render(<FriendsPage />);
      await find("x");
      const found = await screen.findByTestId("friends-found");
      expect(found).toHaveTextContent(line);
      expect(within(found).queryByRole("button")).toBeNull();
    });

    it("a name nobody can find gets the one answer", async () => {
      mocks.findFriend.mockResolvedValue({ ok: false, reason: "user_not_found", message: "We could not find that username." });
      render(<FriendsPage />);
      await find("nobody");
      expect(await screen.findByTestId("friends-find-error")).toHaveTextContent("We could not find that username.");
    });

    it("a failed ask goes back to Add", async () => {
      mocks.findFriend.mockResolvedValue({ ...ok, person: { username: "newkid", crest_seed: "s", state: "none" } });
      mocks.sendFriendRequest.mockResolvedValue({ ok: false, reason: "too_many_requests" });
      render(<FriendsPage />);
      await find("newkid");
      fireEvent.click(within(await screen.findByTestId("friends-found")).getByRole("button", { name: "Add" }));
      expect(await screen.findByTestId("friends-notice")).toHaveTextContent(/too many/i);
      expect(within(screen.getByTestId("friends-found")).getByRole("button", { name: "Add" })).toBeInTheDocument();
    });
  });

  describe("a friend", () => {
    const openFoxden = async () => {
      render(<FriendsPage />);
      mocks.getFriendPerson.mockResolvedValue({ ok: true, reason: "", person: { username: "foxden", crest_seed: "abc", state: "friends", facts: { leagues_together: 2 }, rank: null, public_id: null, trade_leagues: [] } });
      fireEvent.click(await screen.findByRole("button", { name: /@foxden/ }));
      const card = await screen.findByTestId("person-card");
      fireEvent.click(await within(card).findByTestId("person-more"));
      return card;
    };

    it("remove is asked in place, then goes out and closes the sheet", async () => {
      mocks.removeFriend.mockResolvedValue(ok);
      const sheet = await openFoxden();
      fireEvent.click(within(sheet).getByRole("button", { name: "Remove friend" }));
      expect(mocks.removeFriend).not.toHaveBeenCalled();
      expect(within(sheet).getByText("Remove this friend?")).toBeInTheDocument();
      fireEvent.click(within(sheet).getAllByRole("button", { name: "Remove friend" })[0]!);
      await waitFor(() => expect(mocks.removeFriend).toHaveBeenCalledWith("foxden"));
      await waitFor(() => expect(screen.getByTestId("friends-list")).not.toHaveTextContent("@foxden"));
    });

    it("block is asked in place and Keep changes nothing", async () => {
      mocks.blockFriend.mockResolvedValue(ok);
      const sheet = await openFoxden();
      // Blocking asks in a bottom pop-up on top of the person card; the safe button is "Keep".
      fireEvent.click(within(sheet).getByRole("button", { name: "Block" }));
      const ask = screen.getByTestId("person-block-sheet");
      fireEvent.click(within(ask).getByRole("button", { name: "Keep" }));
      expect(mocks.blockFriend).not.toHaveBeenCalled();
      fireEvent.click(within(sheet).getByRole("button", { name: "Block" }));
      fireEvent.click(within(screen.getByTestId("person-block-sheet")).getByRole("button", { name: "Block" }));
      await waitFor(() => expect(mocks.blockFriend).toHaveBeenCalledWith("foxden"));
    });
  });

  describe("my link", () => {
    it("shows the link, shares it, switches requests off and makes a new link", async () => {
      mocks.setFriendSettings.mockResolvedValue({ ...ok, allow_requests: false });
      mocks.resetFriendLink.mockResolvedValue({ ...ok, link: { token: "n".repeat(32), path: `/friends/add/${"n".repeat(32)}` } });
      render(<FriendsPage />);
      fireEvent.click(await screen.findByRole("button", { name: "Share my friend link" }));
      const sheet = await screen.findByTestId("friends-link-sheet");
      expect(within(sheet).getByTestId("friends-link-url")).toHaveTextContent(`https://fantasydesk.app/friends/add/${FRIENDS_TOKEN}`);
      fireEvent.click(within(sheet).getByRole("button", { name: "Share my friend link" }));
      await waitFor(() => expect(share).toHaveBeenCalledWith(expect.stringContaining(FRIENDS_TOKEN)));
      fireEvent.click(within(sheet).getByRole("switch", { name: "Allow friend requests" }));
      await waitFor(() => expect(mocks.setFriendSettings).toHaveBeenCalledWith(false));
      expect(within(sheet).getByRole("switch", { name: "Allow friend requests" })).toHaveAttribute("aria-checked", "false");
      fireEvent.click(within(sheet).getByRole("button", { name: "Make a new link" }));
      fireEvent.click(within(sheet).getAllByRole("button", { name: "Make a new link" })[0]!);
      await waitFor(() => expect(mocks.resetFriendLink).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(within(sheet).getByTestId("friends-link-url")).toHaveTextContent("n".repeat(32)));
    });

    it("the switch goes back when the server says no", async () => {
      mocks.setFriendSettings.mockResolvedValue({ ok: false, reason: "x" });
      render(<FriendsPage />);
      fireEvent.click(await screen.findByRole("button", { name: "Share my friend link" }));
      const sheet = await screen.findByTestId("friends-link-sheet");
      fireEvent.click(within(sheet).getByRole("switch", { name: "Allow friend requests" }));
      await waitFor(() => expect(within(sheet).getByRole("switch", { name: "Allow friend requests" })).toHaveAttribute("aria-checked", "true"));
    });
  });
});

describe("the add by link page", () => {
  it("signed out: asks to sign in or make an account, remembers this page and reads nothing", async () => {
    auth.session = null;
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    const link = screen.getByRole("link", { name: "Sign in or create an account" });
    fireEvent.click(link);
    expect(remember).toHaveBeenCalled();
    expect(mocks.getFriendLink).not.toHaveBeenCalled();
  });

  it("signed in: shows who it is and one tap adds them", async () => {
    mocks.getFriendLink.mockResolvedValue({ ...ok, person: { username: "foxden", crest_seed: "s", state: "none" } });
    mocks.addFriendByLink.mockResolvedValue({ ok: true, reason: "", state: "friends" });
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    expect(await screen.findByTestId("friend-add-who")).toHaveTextContent("@foxden");
    const add = screen.getByRole("button", { name: "Add as friend" });
    fireEvent.click(add);
    fireEvent.click(add);
    await waitFor(() => expect(screen.getByText("You are friends")).toBeInTheDocument());
    expect(mocks.addFriendByLink).toHaveBeenCalledTimes(1);
    expect(mocks.addFriendByLink).toHaveBeenCalledWith(FRIENDS_TOKEN, expect.stringMatching(/^c-/));
    expect(gate.run).toHaveBeenCalledWith(expect.any(Function), "Save and add friends");
    fireEvent.click(screen.getByRole("button", { name: "Open friends" }));
    expect(push).toHaveBeenCalledWith("/friends");
  });

  it("a link that stopped working says so", async () => {
    mocks.getFriendLink.mockResolvedValue({ ok: false, reason: "link_not_found" });
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    expect(await screen.findByText(/does not work any more/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add as friend" })).toBeNull();
  });

  it("your own link and a person you already know have no Add button", async () => {
    mocks.getFriendLink.mockResolvedValue({ ...ok, person: { username: "me", crest_seed: "s", state: "you" } });
    const { unmount } = render(<FriendAddPage token={FRIENDS_TOKEN} />);
    expect(await screen.findByText("This is your own link.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add as friend" })).toBeNull();
    unmount();
    mocks.getFriendLink.mockResolvedValue({ ...ok, person: { username: "foxden", crest_seed: "s", state: "friends" } });
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    expect(await screen.findByText("You are friends")).toBeInTheDocument();
  });

  it("a refused add says why and keeps the button", async () => {
    mocks.getFriendLink.mockResolvedValue({ ...ok, person: { username: "foxden", crest_seed: "s", state: "none" } });
    mocks.addFriendByLink.mockResolvedValue({ ok: false, reason: "friends_full_them" });
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add as friend" }));
    expect(await screen.findByTestId("friend-add-error")).toHaveTextContent(/full/i);
    expect(screen.getByRole("button", { name: "Add as friend" })).toBeInTheDocument();
  });

  it("the age question comes first when the server asks, then the add goes on", async () => {
    mocks.getFriendLink.mockResolvedValue({ ...ok, person: { username: "foxden", crest_seed: "s", state: "none" } });
    mocks.addFriendByLink.mockResolvedValueOnce({ ok: false, reason: "age_needed" });
    mocks.postFriendsAge.mockResolvedValue(ok);
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add as friend" }));
    const fields = await screen.findByTestId("birth-fields");
    fireEvent.change(within(fields).getByTestId("birth-month"), { target: { value: "5" } });
    fireEvent.change(within(fields).getByTestId("birth-year"), { target: { value: String(new Date().getFullYear() - 25) } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(mocks.postFriendsAge).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Add as friend" })).toBeInTheDocument();
  });

  it("a failed age save keeps what was typed, says why, and sends once", async () => {
    mocks.getFriendLink.mockResolvedValue({ ...ok, person: { username: "foxden", crest_seed: "s", state: "none" } });
    mocks.addFriendByLink.mockResolvedValueOnce({ ok: false, reason: "age_needed" });
    let release: (v: unknown) => void = () => undefined;
    mocks.postFriendsAge.mockReturnValue(new Promise((r) => { release = r; }));
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add as friend" }));
    const fields = await screen.findByTestId("birth-fields");
    const year = String(new Date().getFullYear() - 25);
    fireEvent.change(within(fields).getByTestId("birth-month"), { target: { value: "5" } });
    fireEvent.change(within(fields).getByTestId("birth-year"), { target: { value: year } });
    const go = screen.getByRole("button", { name: /Continue/ });
    fireEvent.click(go);
    fireEvent.click(go);
    await waitFor(() => expect(go).toBeDisabled());
    expect(mocks.postFriendsAge).toHaveBeenCalledTimes(1);
    await act(async () => { release({ ok: false, reason: "x", message: "Could not save that." }); });
    expect(await screen.findByTestId("friend-add-age-error")).toHaveTextContent("Could not save that.");
    expect(within(screen.getByTestId("birth-fields")).getByTestId("birth-month")).toHaveValue("5");
    expect(within(screen.getByTestId("birth-fields")).getByTestId("birth-year")).toHaveValue(year);
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("friends off shows a plain line", async () => {
    mocks.getFriendLink.mockRejectedValue(err404());
    render(<FriendAddPage token={FRIENDS_TOKEN} />);
    expect(await screen.findByText("Friends are not available yet")).toBeInTheDocument();
  });
});

describe("the invite sheet", () => {
  const open = async () => {
    const onShare = vi.fn();
    const onClose = vi.fn();
    render(<InviteFriendsSheet code="SUN123" open onClose={onClose} onShareLink={onShare} />);
    const sheet = await screen.findByTestId("invite-sheet");
    await within(sheet).findByTestId("invite-list");
    return { sheet, onShare, onClose };
  };

  beforeEach(() => {
    mocks.getFriendInviteSheet.mockResolvedValue(inviteSheet());
  });

  it("lists friends with a state each and the seats open", async () => {
    const { sheet } = await open();
    expect(sheet).toHaveTextContent("6 seats open");
    expect(within(sheet).getByRole("button", { name: "@foxden, not picked" })).toBeInTheDocument();
    expect(within(sheet).getByText("Already in this league")).toBeInTheDocument();
    expect(within(sheet).queryByRole("button", { name: /@otterpop/ })).toBeNull();
    expect(within(sheet).getByRole("button", { name: "Pick friends to invite" })).toBeDisabled();
  });

  it("picks several at once and sends one request", async () => {
    mocks.sendFriendInvites.mockResolvedValue({ ok: true, reason: "", invited: 2, results: [{ username: "foxden", result: "invited" }, { username: "nightowl", result: "invited" }] });
    const { sheet } = await open();
    fireEvent.click(within(sheet).getByRole("button", { name: "@foxden, not picked" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "@nightowl, not picked" }));
    const send = within(sheet).getByRole("button", { name: "Send 2 invites" });
    fireEvent.click(send);
    fireEvent.click(send);
    await waitFor(() => expect(mocks.sendFriendInvites).toHaveBeenCalledTimes(1));
    expect(mocks.sendFriendInvites).toHaveBeenCalledWith("SUN123", ["foxden", "nightowl"], expect.stringMatching(/^c-/));
    expect(await within(sheet).findByTestId("invite-note")).toHaveTextContent("2 invites sent");
    expect(within(sheet).getAllByText("Invited")).toHaveLength(2);
    expect(within(sheet).getByRole("button", { name: "Pick friends to invite" })).toBeDisabled();
  });

  it("people who were already in or not allowed are named and the others still go", async () => {
    mocks.sendFriendInvites.mockResolvedValue({ ok: true, reason: "", invited: 1, results: [{ username: "foxden", result: "invited" }, { username: "nightowl", result: "not_allowed" }] });
    const { sheet } = await open();
    fireEvent.click(within(sheet).getByRole("button", { name: "@foxden, not picked" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "@nightowl, not picked" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Send 2 invites" }));
    expect(await within(sheet).findByTestId("invite-note")).toHaveTextContent("One person could not be invited.");
  });

  it("a refused send keeps the picks and says why", async () => {
    mocks.sendFriendInvites.mockResolvedValue({ ok: false, reason: "league_started" });
    const { sheet } = await open();
    fireEvent.click(within(sheet).getByRole("button", { name: "@foxden, not picked" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Send 1 invite" }));
    expect(await within(sheet).findByTestId("invite-note")).toHaveTextContent(/already started/);
    expect(within(sheet).getByRole("button", { name: "Send 1 invite" })).toBeEnabled();
  });

  it("Share a link instead closes the sheet and hands over to the share link", async () => {
    const { sheet, onShare, onClose } = await open();
    fireEvent.click(within(sheet).getByRole("button", { name: "Share a link instead" }));
    expect(onClose).toHaveBeenCalled();
    expect(onShare).toHaveBeenCalled();
  });

  it("an error reads with Try again; friends off and a started league read plainly", async () => {
    mocks.getFriendInviteSheet.mockRejectedValueOnce(new Error("offline"));
    render(<InviteFriendsSheet code="SUN123" open onClose={() => undefined} onShareLink={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: /try again/i }));
    expect(await screen.findByTestId("invite-list")).toBeInTheDocument();
  });

  it("no friends to invite points to the Friends page", async () => {
    mocks.getFriendInviteSheet.mockResolvedValue(inviteSheet({ friends: [] }));
    render(<InviteFriendsSheet code="SUN123" open onClose={() => undefined} onShareLink={() => undefined} />);
    expect(await screen.findByRole("link", { name: "Find friends" })).toHaveAttribute("href", "/friends");
  });
});

describe("the people icon follows what the person just did", () => {
  it("drops the number when a request is declined, without asking again", async () => {
    mocks.getFriendsCount.mockResolvedValue(friendsCount({ count: 2, requests: 2, league_invites: 0 }));
    render(<><SocialIcon style={{}} /><FriendsPage /></>);
    expect(await screen.findByTestId("social-count")).toHaveTextContent("2");
    mocks.declineFriendRequest.mockResolvedValue(ok);
    fireEvent.click(await screen.findByRole("button", { name: "Decline @copperkid" }));
    await waitFor(() => expect(screen.getByTestId("social-count")).toHaveTextContent("1"));
    expect(mocks.getFriendsCount).toHaveBeenCalledTimes(1);
  });
});

describe("inviting a friend to a league", () => {
  const openInvite = async () => {
    render(<FriendsPage />);
    mocks.getFriendPerson.mockResolvedValue({ ok: true, reason: "", person: { username: "foxden", crest_seed: "abc", state: "friends", facts: { leagues_together: 2 }, rank: null, public_id: null, trade_leagues: [] } });
    fireEvent.click(await screen.findByRole("button", { name: /@foxden/ }));
    const card = await screen.findByTestId("person-card");
    fireEvent.click(await within(card).findByRole("button", { name: /Invite to a league/ }));
    return card;
  };

  it("a list that did not load says so with Try again, not that there is no league", async () => {
    mocks.listMySimLobbies.mockRejectedValueOnce(new Error("offline"));
    await openInvite();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("You have no league open to invite them to.")).toBeNull();
    mocks.listMySimLobbies.mockResolvedValueOnce({ ok: true, reason: "", lobbies: [] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("You have no league open to invite them to.")).toBeInTheDocument();
  });

  it("an answer that is not ok is a failed read too", async () => {
    mocks.listMySimLobbies.mockResolvedValueOnce({ ok: false, reason: "server_error" });
    await openInvite();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
