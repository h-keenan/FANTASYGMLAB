// Twin file: web-next/src/lib/simFriendsFixtures.ts and mobile/src/lib/simFriendsFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Made-up server answers for the Friends list (the shapes of docs/fantasy-sim-api.md, "Friends"). The tests build every screen state from
// these and pictures of each state render a page with them. Every name here is invented.
import type { FriendsCountResponse, FriendsPageResponse, InviteSheetResponse } from "./simFriends.ts";

const p = (username: string, sub: string, extra: Record<string, unknown> = {}) => ({ username, crest_seed: `seed-${username}`, sub, ...extra });

export const FRIENDS_TOKEN = "k3J9xQ2mT7vB1nR8wZ4yD6cL0aF5hGpU";

export function friendsPage(over: Partial<FriendsPageResponse> = {}): FriendsPageResponse {
  return {
    ok: true,
    reason: "",
    requests_in: [p("copperkid", "In Sunday Crew")],
    requests_out: [p("brookline", "Asked 2 days ago")],
    league_invites: [{ ...p("mooseline", "Thursday Lights, 6 of 10 seats"), league: { name: "Thursday Lights", code: "THU123", seats_total: 10, seats_filled: 6, seats_open: 4 } }],
    friends: {
      items: [
        p("foxden", "In 2 leagues with you", { leagues_together: 2 }),
        p("nightowl", "In 1 league with you", { leagues_together: 1 }),
        p("bisonbeth", "Gold II"),
        p("otterpop", "Silver I"),
      ],
      total: 4,
      page: 1,
      page_size: 25,
      has_more: false,
      max: 200,
    },
    link: { token: FRIENDS_TOKEN, path: `/friends/add/${FRIENDS_TOKEN}` },
    allow_requests: true,
    badge: 2,
    limits: { max_friends: 200, max_requests: 20 },
    ...over,
  };
}

export function friendsEmpty(): FriendsPageResponse {
  return friendsPage({
    requests_in: [],
    requests_out: [],
    league_invites: [],
    friends: { items: [], total: 0, page: 1, page_size: 25, has_more: false, max: 200 },
    badge: 0,
  });
}

export const FRIENDS_SUGGESTIONS = [p("redwillow", "In 1 league with you", { leagues_together: 1 }), p("harborjay", "Silver II")];

export function friendsCount(over: Partial<FriendsCountResponse> = {}): FriendsCountResponse {
  return { ok: true, reason: "", count: 2, requests: 1, league_invites: 1, ...over };
}

export function inviteSheet(over: Partial<InviteSheetResponse> = {}): InviteSheetResponse {
  return {
    ok: true,
    reason: "",
    lobby: { name: "Sunday Crew", code: "SUN123", seats_total: 10, seats_filled: 4, seats_open: 6 },
    friends: [
      { ...p("foxden", "Played 3 seasons with you"), state: "can_invite" },
      { ...p("nightowl", "Played 1 season with you"), state: "can_invite" },
      { ...p("bisonbeth", "Gold II"), state: "can_invite" },
      { ...p("otterpop", "Already in this league"), state: "in" },
    ],
    suggestions: [],
    ...over,
  };
}
