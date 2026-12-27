/**
 * The first-screen visual: a preview of The Desk drawn from made-up data. Pure data, byte-identical on web and app
 * (scripts/check_lib_twins.mjs). Everything here is invented: the leagues, the scores and the players are initials and a
 * "J. Surname" name that is not a real player, so there are no photos, NFL logos or team marks (rights undecided). One
 * swappable component reads it (web ui/DeskPreview.tsx, app DeskPreview.tsx). Text sits on a fixed dark panel in both themes,
 * so contrast never depends on the device theme.
 */
export interface DeskPreviewLeague {
  key: string;
  name: string;
  /** Winning, Losing or a kickoff line. */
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
  { key: "l3", name: "Family Dynasty", status: "8:20 PM kickoff", winning: false, mine: null, theirs: null },
];

export const DESK_PREVIEW_ATTENTION_TITLE = "Needs attention";
export const DESK_PREVIEW_ATTENTION = { initials: "JH", title: "Start J. Harper", sub: "Sunday Regulars, flex", delta: "+4.2" } as const;

export const DESK_PREVIEW_ALT = "Sample Desk with made-up leagues, scores and players";
