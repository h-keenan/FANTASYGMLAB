// Shared (web + mobile twin): which NFL season it is, from the one rollover rule the server's season clock uses
// (modules/season_clock.season_from_calendar): the season flips at kickoff, the Thursday after Labor Day, not on January 1.
// Use this only where the server sends no season; a season the server sent always wins. Pure and import-free.

/** NFL kickoff of a year: the Thursday after Labor Day (the first Monday of September). */
export function nflKickoffDay(year: number): Date {
  const labor = new Date(year, 8, 1);
  while (labor.getDay() !== 1) labor.setDate(labor.getDate() + 1);
  return new Date(year, 8, labor.getDate() + 3);
}

/** The NFL season in effect on `now` (local date). Jan 1 2027 is still the 2026 season. */
export function nflSeason(now: Date = new Date()): number {
  const year = now.getFullYear();
  const day = new Date(year, now.getMonth(), now.getDate());
  return day.getTime() >= nflKickoffDay(year).getTime() ? year : year - 1;
}
