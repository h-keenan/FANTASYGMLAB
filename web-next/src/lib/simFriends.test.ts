// @vitest-environment node
import assert from "node:assert/strict";
import { it } from "vitest";

import { friendsPage } from "./simFriendsFixtures.ts";
import {
  friendAddPath,
  friendCrestLetter,
  friendFindAction,
  friendLinkUrl,
  friendNameInput,
  friendReasonText,
  friendLinkView,
  friendTokenFromUrl,
  friendsCountLabel,
  friendsGate,
  friendsIconLabel,
  friendsOff,
  friendsErrorOff,
  inviteApplyResults,
  inviteProblemLine,
  inviteSendLabel,
  inviteSorted,
  inviteToggle,
  type InviteSheetFriend,
} from "./simFriends.ts";

const f = (username: string, state: InviteSheetFriend["state"]): InviteSheetFriend => ({ username, crest_seed: `s-${username}`, state });

it("friends off is a 404 or friends_unavailable, nothing else", () => {
  assert.equal(friendsOff({ ok: false, reason: "friends_unavailable" }), true);
  assert.equal(friendsOff({ ok: false, reason: "age_needed" }), false);
  assert.equal(friendsOff({ ok: true, reason: "" }), false);
  assert.equal(friendsErrorOff({ status: 404 }), true);
  assert.equal(friendsErrorOff({ status: 503 }), false);
  assert.equal(friendsErrorOff(new Error("x")), false);
});

it("the page gate tells ready, off, age, under 13 and failed apart", () => {
  assert.equal(friendsGate(friendsPage()), "ready");
  assert.equal(friendsGate({ ok: false, reason: "friends_unavailable" }), "off");
  assert.equal(friendsGate({ ok: false, reason: "age_needed" }), "age");
  assert.equal(friendsGate({ ok: false, reason: "under_13" }), "under_13");
  assert.equal(friendsGate({ ok: false, reason: "boom" }), "failed");
  assert.equal(friendsGate(null), "failed");
});

it("names are read as typed: no @, any case, trimmed", () => {
  assert.equal(friendNameInput("  @FoxDen "), "FoxDen");
  assert.equal(friendCrestLetter("@foxden"), "F");
  assert.equal(friendCrestLetter(""), "?");
});

it("each request state gets one button or none", () => {
  assert.deepEqual(friendFindAction("none"), { label: "Add", kind: "send", line: "" });
  assert.equal(friendFindAction("requested_you").kind, "accept");
  for (const s of ["friends", "requested", "you"] as const) assert.equal(friendFindAction(s).kind, "none");
  assert.equal(friendFindAction("requested").line, "Request sent");
});

it("the count shows nothing at zero and 9+ past nine", () => {
  assert.equal(friendsCountLabel(0), "");
  assert.equal(friendsCountLabel(undefined), "");
  assert.equal(friendsCountLabel(2), "2");
  assert.equal(friendsCountLabel(12), "9+");
  assert.equal(friendsIconLabel(0), "Friends");
  assert.equal(friendsIconLabel(2), "Friends, 2 waiting");
});

it("the link token is read from a web or app address", () => {
  const t = "k3J9xQ2mT7vB1nR8wZ4yD6cL0aF5hGpU";
  assert.equal(friendTokenFromUrl(`https://fantasydesk.app/friends/add/${t}`), t);
  assert.equal(friendTokenFromUrl(`fantasygmlab://friends/add/${t}?x=1`), t);
  assert.equal(friendTokenFromUrl("fantasygmlab://friends/add/short"), null);
  assert.equal(friendTokenFromUrl("https://fantasydesk.app/friends/ABC123"), null);
  assert.equal(friendTokenFromUrl(null), null);
  assert.equal(friendAddPath(t), `/friends/add/${t}`);
  assert.equal(friendLinkUrl(`/friends/add/${t}`), `https://fantasydesk.app/friends/add/${t}`);
});

it("reasons read in plain words and the server message wins", () => {
  assert.match(friendReasonText("too_many_requests"), /too many/i);
  assert.equal(friendReasonText("user_not_found", "Nope."), "Nope.");
  assert.equal(friendReasonText("weird"), "That did not go through. Try again.");
});

it("the invite sheet picks only people who can be invited", () => {
  const list = [f("a", "can_invite"), f("b", "invited"), f("c", "in"), f("d", "can_invite")];
  let picked: string[] = [];
  picked = inviteToggle(picked, list[0]!);
  picked = inviteToggle(picked, list[1]!);
  picked = inviteToggle(picked, list[2]!);
  assert.deepEqual(picked, ["a"]);
  picked = inviteToggle(picked, list[3]!);
  assert.deepEqual(picked, ["a", "d"]);
  picked = inviteToggle(picked, list[0]!);
  assert.deepEqual(picked, ["d"]);
  assert.equal(inviteSendLabel(0), "Pick friends to invite");
  assert.equal(inviteSendLabel(1), "Send 1 invite");
  assert.equal(inviteSendLabel(2), "Send 2 invites");
  assert.deepEqual(inviteSorted([f("c", "in"), f("b", "invited"), f("a", "can_invite")]).map((x) => x.username), ["a", "b", "c"]);
});

it("the invite sheet never picks more than 20", () => {
  const many = Array.from({ length: 25 }, (_, i) => f(`u${i}`, "can_invite"));
  let picked: string[] = [];
  for (const m of many) picked = inviteToggle(picked, m);
  assert.equal(picked.length, 20);
});

it("invite results move people to invited or in and name what failed", () => {
  const list = [f("a", "can_invite"), f("b", "can_invite"), f("c", "can_invite"), f("d", "can_invite")];
  const out = inviteApplyResults(list, [
    { username: "a", result: "invited" },
    { username: "b", result: "already_in" },
    { username: "c", result: "not_allowed" },
  ]);
  assert.deepEqual(out.map((x) => x.state), ["invited", "in", "can_invite", "can_invite"]);
  assert.equal(inviteProblemLine([{ username: "c", result: "not_allowed" }]), "One person could not be invited.");
  assert.match(inviteProblemLine([{ username: "c", result: "league_full" }]), /filled up/);
  assert.equal(inviteProblemLine([{ username: "a", result: "invited" }]), "");
});

it("the link page reads who the link is for and what you can do", () => {
  const person = (state: "none" | "friends" | "requested" | "you") => ({ ok: true, reason: "", person: { username: "foxden", crest_seed: "s", state } });
  assert.equal(friendLinkView(person("none")), "ready");
  assert.equal(friendLinkView(person("friends")), "already");
  assert.equal(friendLinkView(person("requested")), "requested");
  assert.equal(friendLinkView(person("you")), "self");
  assert.equal(friendLinkView({ ok: false, reason: "link_not_found" }), "gone");
  assert.equal(friendLinkView({ ok: false, reason: "friends_unavailable" }), "off");
  assert.equal(friendLinkView({ ok: false, reason: "age_needed" }), "age");
  assert.equal(friendLinkView({ ok: false, reason: "under_13" }), "under_13");
  assert.equal(friendLinkView({ ok: false, reason: "boom" }), "failed");
  assert.equal(friendLinkView(null), "failed");
});
