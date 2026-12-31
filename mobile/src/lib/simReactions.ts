// Twin file: web-next/src/lib/simReactions.ts and mobile/src/lib/simReactions.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Quick reactions between the two people in a shared Fantasy Sim league matchup: the response types, the words and the small rules the
// pages need. Pure, no React. The server owns the list and every rule (modules/sim/league_reactions.py); this file only reads its answer.
// With the feature off the server sends no `reactions` field at all and nothing here is drawn.

export interface ReactionOption {
  id: string;
  text: string;
  when: "before" | "after" | "any";
}

export interface ReactionShown {
  id: string;
  text: string;
}

/** One game that can carry reactions. `you` games also say what each person sent; everybody else's games only have a count. */
export interface ReactionMatchup {
  week: number;
  when: "before" | "after";
  home: string;
  away: string;
  count: number;
  you: boolean;
  can_react: boolean;
  choices?: string[];
  mine?: ReactionShown | null;
  theirs?: (ReactionShown & { from: string }) | null;
}

export interface ReactionsBlock {
  options: ReactionOption[];
  muted: boolean;
  matchups: ReactionMatchup[];
}

export interface ReactionsResponse {
  ok?: boolean;
  reason?: string;
  message?: string;
  reactions?: ReactionsBlock;
  muted?: boolean;
}

export const REACT_LABEL = "React";
export const REACT_CHANGE = "Change reaction";
export const REACT_TITLE = "React";
export const REACT_TAKE_BACK = "Take it back";
export const REACT_HIDE = "Hide reactions";
export const REACT_SHOW = "Show reactions";
export const REACT_HIDDEN_NOTE = "Reactions are hidden for you.";
export const REACT_ERROR = "Could not send that. Try again.";
export const REACT_MUTE_ERROR = "Could not change that. Try again.";

const REASONS: Record<string, string> = {
  reactions_off: "Reactions are hidden for you. Show them first.",
  opponent_is_ai: "Only people can get a reaction.",
  not_now: "That one is not for this part of the week.",
  no_matchup: "There is no game to react to.",
  slow_down: "One moment, then try again.",
  too_many_changes: "You changed this a lot. It stays as it is for now.",
  not_member: "You are not in this league.",
  league_not_playing: "This league is not playing yet.",
  reactions_unavailable: "Reactions are not available right now. Try again later.",
};

export function reactionReasonText(reason: string | undefined): string {
  return (reason && REASONS[reason]) || REACT_ERROR;
}

/** The game the viewer is in, for one week and one part of it ("before" the game or "after" it). */
export function myMatchup(block: ReactionsBlock | null | undefined, week: number | null | undefined, when: "before" | "after"): ReactionMatchup | null {
  if (!block || week == null) return null;
  return block.matchups.find((m) => m.you && m.week === week && m.when === when) ?? null;
}

/** The options this game accepts now, in the server's order. */
export function choicesFor(block: ReactionsBlock, m: ReactionMatchup): ReactionOption[] {
  const ok = new Set(m.choices ?? []);
  return block.options.filter((o) => ok.has(o.id));
}

/** The two short tags on a game: what the other person sent, and what you sent. */
export function reactionTags(m: ReactionMatchup): string[] {
  return [m.theirs ? `${m.theirs.from}: ${m.theirs.text}` : "", m.mine ? `You: ${m.mine.text}` : ""].filter(Boolean);
}

export function showsControl(block: ReactionsBlock | null | undefined, m: ReactionMatchup | null): boolean {
  return Boolean(block && !block.muted && m && m.can_react && choicesFor(block, m).length > 0);
}

/** Whether a reaction row draws anything for this game (the quiet "hidden" line, a tag, or the control). The row and the card around it use this one rule. */
export function reactionDraws(block: ReactionsBlock | null | undefined, week: number | null | undefined, when: "before" | "after", opponentIsPerson: boolean): boolean {
  if (!block) return false;
  if (block.muted) return when === "before" && opponentIsPerson;
  const m = myMatchup(block, week, when);
  return Boolean(m && (reactionTags(m).length > 0 || showsControl(block, m)));
}

export type ReactionOutcome = { kind: "done"; block: ReactionsBlock } | { kind: "error"; message: string };

export function reactionOutcome(res: ReactionsResponse | null | undefined): ReactionOutcome {
  if (res && res.ok && res.reactions) return { kind: "done", block: res.reactions };
  return { kind: "error", message: reactionReasonText(res?.reason) };
}

/** A failed or offline send: a plain "Try again" line. */
export function reactionFailure(): ReactionOutcome {
  return { kind: "error", message: REACT_ERROR };
}

/**
 * Which block to draw: the one a send just answered with, until the page reads the league again and hands down a newer one. `base` is the
 * block the answer was made on top of, so a fresh read always wins over an older send.
 */
export function currentBlock(
  fromPage: ReactionsBlock | undefined,
  sent: { base: ReactionsBlock | undefined; block: ReactionsBlock } | null,
): ReactionsBlock | undefined {
  return sent && sent.base === fromPage ? sent.block : fromPage;
}
