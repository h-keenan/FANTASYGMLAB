// Fixtures for the quick-reactions screens (tests and picture reviews). Not twinned: the app draws the same shapes from its own tests.
import type { ReactionMatchup, ReactionOption, ReactionsBlock } from "./simReactions.ts";

export const REACTION_OPTIONS: ReactionOption[] = [
  { id: "good_luck", text: "Good luck", when: "before" },
  { id: "lets_go", text: "Let's go", when: "before" },
  { id: "good_game", text: "Good game", when: "after" },
  { id: "nice_win", text: "Nice win", when: "after" },
  { id: "ouch", text: "Ouch", when: "after" },
  { id: "lucky", text: "Lucky", when: "after" },
  { id: "rematch", text: "Rematch?", when: "after" },
];

const BEFORE: string[] = ["good_luck", "lets_go"];
const AFTER: string[] = ["good_game", "nice_win", "ouch", "lucky", "rematch"];

/** Your game this week against a person (nothing sent yet), plus last week's game with a reaction each way and a third game with a count. */
export function reactionsBlock(over: Partial<ReactionsBlock> = {}, games: Partial<ReactionMatchup>[] = []): ReactionsBlock {
  const base: ReactionMatchup[] = [
    { week: 9, when: "before", home: "3", away: "8", count: 0, you: true, can_react: true, choices: BEFORE, mine: null, theirs: null },
    { week: 8, when: "after", home: "3", away: "5", count: 2, you: true, can_react: true, choices: AFTER, mine: { id: "good_game", text: "Good game" }, theirs: { id: "nice_win", text: "Nice win", from: "Pike Street Owls" } },
    { week: 8, when: "after", home: "1", away: "2", count: 1, you: false, can_react: false },
  ];
  return { options: REACTION_OPTIONS, muted: false, matchups: base.map((m, i) => ({ ...m, ...(games[i] ?? {}) })), ...over };
}

export const MUTED_BLOCK: ReactionsBlock = { options: REACTION_OPTIONS, muted: true, matchups: [] };
