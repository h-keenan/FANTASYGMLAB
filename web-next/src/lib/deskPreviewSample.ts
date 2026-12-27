/**
 * The first-screen visual: a preview of the live Desk drawn from made-up data. Pure data, byte-identical on web and app
 * (scripts/check_lib_twins.mjs). Everything is invented: the leagues, scores, players and games. A player is initials and a
 * "J. Surname" name that is not a real player, so there are no photos, NFL logos or team marks. One swappable component reads it
 * (web ui/DeskPreview.tsx, app DeskPreview.tsx). It sits on a fixed dark panel in both themes, so contrast never depends on the
 * device theme, and it uses no fades (those are allowed on the Desk itself only).
 */
export interface DeskPreviewLeague {
  key: string;
  name: string;
  status: string;
  winning: boolean;
  /** Your score and theirs; null before kickoff (the kickoff time is the status instead of "0.0 to 0.0"). */
  mine: string | null;
  theirs: string | null;
}

export const DESK_PREVIEW_TITLE = "The Desk";
export const DESK_PREVIEW_SUMMARY = "Winning 1 of 3";
export const DESK_PREVIEW_LEAGUES: readonly DeskPreviewLeague[] = [
  { key: "l1", name: "Sunday Regulars", status: "Winning", winning: true, mine: "57.7", theirs: "49.0" },
  { key: "l2", name: "Work League", status: "Losing", winning: false, mine: "41.2", theirs: "60.8" },
  { key: "l3", name: "Family Dynasty", status: "Kickoff 8:20 PM", winning: false, mine: null, theirs: null },
];

export const DESK_PREVIEW_PLAYERS_TITLE = "Your players";
export const DESK_PREVIEW_PLAYERS = [
  { initials: "JH", name: "J. Harper", points: "21.8" },
  { initials: "MR", name: "M. Rivera", points: "16.1" },
] as const;

export const DESK_PREVIEW_GAME = { away: "RIV", awayScore: "17", home: "HAR", homeScore: "24", clock: "Q4 2:11" } as const;

export const DESK_PREVIEW_ALT = "Sample Desk with made-up leagues, scores and players";
