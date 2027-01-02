// Twin file: web-next/src/lib/simInvite.ts and mobile/src/lib/simInvite.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The signed-out invite page for a Fantasy Sim league link (/join/CODE, fantasygmlab://join/CODE): the answer of
// GET /v1/sim/lobbies/preview/CODE (modules/sim/lobby.py invite_view), what each state of the page says, the facts under the league
// name and the four "What is FantasyDesk?" cards. Pure, no React. Every claim here is true in the product today: the commissioner
// starts a league by hand (it never starts by itself), empty seats are played by computer teams, a season has playoffs and a new week
// opens every 1, 2 or 3 days.

export type InviteStatus = "open" | "full" | "started" | "closed" | "not_found";

export interface SimInviteSeat {
  /** Null when the name is under review: the seat shows a plain crest and the words "Hidden name". */
  team_name: string | null;
  /** The team's crest slot: the colour it keeps in the lobby and all season. Absent on an older server. */
  crest_slot?: number | null;
}

export interface SimInvite {
  status: InviteStatus;
  league_name?: string | null;
  host_team?: string | null;
  teams?: number;
  seats_filled?: number;
  /** Teams a person could take: the empty seats of a lobby, or the teams a started league's commissioner opened. */
  seats_open?: number;
  /** The league's main rules in two short lines (scoring, draft). */
  rules?: string[];
  seats?: SimInviteSeat[];
  starts_text?: string;
  week_hours?: number;
  week_text?: string;
  season_text?: string;
}

/** `reason`: "" | "lobby_not_found" | "sim_storage_unavailable" from the server, or "network", "busy" (429) and "unavailable" (404, flag off) from the client. */
export interface SimInvitePreview {
  ok: boolean;
  reason: string;
  invite?: SimInvite;
}

/** What the preview answered, from its HTTP status and body. Never throws. */
export function invitePreviewAnswer(status: number, body: unknown): SimInvitePreview {
  if (status === 429) return { ok: false, reason: "busy" };
  if (status === 404) return { ok: false, reason: "unavailable" };
  if (status >= 500) return { ok: false, reason: "network" };
  if (body && typeof body === "object" && "ok" in body && "reason" in body) return body as SimInvitePreview;
  return { ok: false, reason: "network" };
}

/** The page the person sees. "gone" is both an unknown code and a closed league: the server answers them alike on purpose. */
export type InviteView = "open" | "full" | "started" | "gone" | "offline" | "busy" | "unavailable";

export function inviteView(p: SimInvitePreview): InviteView {
  if (p.ok && p.invite) {
    if (p.invite.status === "started" && (p.invite.seats_open ?? 0) > 0) return "open"; // the commissioner opened a team of a running league
    if (p.invite.status === "open" || p.invite.status === "full" || p.invite.status === "started") return p.invite.status;
    return "gone";
  }
  if (p.reason === "lobby_not_found") return "gone";
  if (p.reason === "busy") return "busy";
  if (p.reason === "unavailable") return "unavailable";
  return "offline";
}

export const INVITE_COPY = {
  eyebrow: "You're invited",
  create: "Create free account and join",
  createOnly: "Create free account",
  haveAccount: "I already have an account",
  signIn: "Sign in",
  free: "Free to join. No card needed.",
  tryAgain: "Try again",
  accountTitle: "Create your free account",
  accountTitleSignIn: "Sign in to join",
  accountLine: "We bring you straight back to this league and save your seat.",
  accountBack: "Back",
  whatTitle: "What is FantasyDesk?",
  whatLine: "Your fantasy football helper. It works with your Sleeper and ESPN leagues.",
  joinFailed: "We could not save your seat yet. Your invite is still here.",
} as const;

/** "Harbor Foxes saved you a seat in their league." The team name can be missing (under review): then it is "A friend". */
export function inviteHostLine(invite: SimInvite): string {
  const host = (invite.host_team ?? "").trim();
  return host ? `${host} saved you a seat in their league.` : "A friend saved you a seat in their league.";
}

export function inviteLeagueName(invite: SimInvite): string {
  return (invite.league_name ?? "").trim() || "A Fantasy Sim league";
}

export interface InviteSeatDraw {
  key: string;
  /** Null for an open seat. */
  name: string | null;
  label: string;
  open: boolean;
  /** The seat's crest slot (null for an open seat or an older server). */
  slot: number | null;
}

/** Every seat of the league in order: the taken ones (with their crest name) then the open ones, so 8 to 14 seats all draw. */
export function inviteSeats(invite: SimInvite): InviteSeatDraw[] {
  const total = Math.max(0, invite.teams ?? 0);
  const taken = (invite.seats ?? []).slice(0, total);
  const out: InviteSeatDraw[] = taken.map((s, i) => ({ key: `t${i}`, name: s.team_name, label: s.team_name ? s.team_name : "Hidden name", open: false, slot: s.crest_slot ?? null }));
  for (let i = taken.length; i < total; i++) out.push({ key: `o${i}`, name: null, label: "Open seat", open: true, slot: null });
  return out;
}

export type InviteFactGlyph = "people" | "clock" | "trophy" | "star" | "sort";
export interface InviteFact {
  glyph: InviteFactGlyph;
  /** The leading bold part ("4 of 10") and the rest ("seats taken"), so the words around a number can be styled alike on both screens. */
  strong?: string;
  text: string;
}

export function inviteFacts(invite: SimInvite): InviteFact[] {
  const filled = invite.seats_filled ?? 0;
  const total = invite.teams ?? 0;
  const season = invite.season_text ?? "Full season with playoffs";
  const week = invite.week_text ? `, ${invite.week_text.charAt(0).toLowerCase()}${invite.week_text.slice(1)}` : "";
  const rules: InviteFact[] = (invite.rules ?? []).slice(0, 2).filter((r) => r.trim()).map((text, i) => ({ glyph: i === 0 ? "star" : "sort", text }));
  return [
    { glyph: "people", strong: `${filled} of ${total}`, text: "seats taken" },
    { glyph: "clock", text: invite.starts_text ?? "Starts when the commissioner starts it" },
    { glyph: "trophy", text: `${season}${week}` },
    ...rules,
  ];
}

/** The line that says what the page cannot do, for the states with no seat to give. */
export function inviteStateCopy(view: InviteView, invite?: SimInvite): { title: string; body: string } {
  const name = invite ? inviteLeagueName(invite) : "This league";
  const host = (invite?.host_team ?? "").trim() || "the commissioner";
  switch (view) {
    case "full":
      return { title: `${name} is full`, body: `Every seat is taken. Ask ${host} if a seat opens up, or start a league of your own.` };
    case "started":
      return { title: `${name} has already started`, body: `New people can only join a team the commissioner opens. Ask ${host} if one is open.` };
    case "gone":
      return { title: "We can't find that league", body: "Check the link or code with whoever sent it. The league may have been closed." };
    case "busy":
      return { title: "Too many tries", body: "Wait a minute, then try again. Your invite link is still good." };
    case "unavailable":
      return { title: "Fantasy Sim leagues are not open right now", body: "Try your link again later." };
    case "offline":
      return { title: "We could not reach FantasyDesk", body: "We couldn't reach the server. Your invite link is still good." };
    default:
      return { title: inviteLeagueName(invite ?? { status: "open" }), body: invite ? inviteHostLine(invite) : "" };
  }
}

/** Which states show Try again (a second look can change the answer). */
export const inviteCanRetry = (view: InviteView): boolean => view === "offline" || view === "busy";

/** Only an open league gets "Create free account and join": the other states have no seat to ask for. */
export const inviteCanJoin = (view: InviteView): boolean => view === "open";

/** The team name a newly joined person gets: their username when they have one, else the server's own default. */
export function inviteTeamName(username: string | null | undefined): string {
  const name = (username ?? "").trim().replace(/^@+/, "");
  return name ? `${name}'s Team`.slice(0, 40) : "";
}

export type FeatureTone = "good" | "muted" | "plain";
export interface FeatureRow {
  pos: string;
  label: string;
  note: string;
  tone: FeatureTone;
}

export type FeatureVisual =
  | { kind: "rows"; rows: FeatureRow[] }
  | { kind: "trade"; give: { pos: string; label: string }; get: { pos: string; label: string }; callout: string }
  | { kind: "score"; you: { label: string; points: string }; them: { label: string; points: string }; middle: string; chance: number; chanceText: string };

export interface InviteFeature {
  key: "start" | "trade" | "season" | "live";
  title: string;
  body: string;
  visual: FeatureVisual;
}

/** The four small cards. The pictures are drawn from these made-up rows (no real player or team names). */
export const INVITE_FEATURES: readonly InviteFeature[] = [
  {
    key: "start",
    title: "Know who to start",
    body: "Lineup, waiver and trade advice for your own team, with the reason in plain words.",
    visual: {
      kind: "rows",
      rows: [
        { pos: "WR", label: "Start your WR3", note: "+4.2", tone: "good" },
        { pos: "WR", label: "Sit your WR2", note: "tough matchup", tone: "muted" },
      ],
    },
  },
  {
    key: "trade",
    title: "Check a trade first",
    body: "See who wins it and what it does for your team before you send it.",
    visual: { kind: "trade", give: { pos: "RB", label: "You give" }, get: { pos: "WR", label: "You get" }, callout: "Good for you: fills your WR need" },
  },
  {
    key: "season",
    title: "Play a season any time",
    body: "Fantasy Sim runs full seasons with friends, even when the NFL is off.",
    visual: {
      kind: "score",
      you: { label: "You", points: "118.4" },
      them: { label: "Rival", points: "104.9" },
      middle: "Week 6",
      chance: 71,
      chanceText: "71% chance to win",
    },
  },
  {
    key: "live",
    title: "Follow your week live",
    body: "Your players, your score and the news that matters to your team.",
    visual: {
      kind: "rows",
      rows: [
        { pos: "QB", label: "Your QB", note: "Q3 4:12  22.6", tone: "plain" },
        { pos: "TE", label: "Your TE", note: "Red zone  9.1", tone: "plain" },
      ],
    },
  },
];
