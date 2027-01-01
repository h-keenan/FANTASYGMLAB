// Twin file: web-next/src/lib/simSwitches.ts and mobile/src/lib/simSwitches.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Which switchable Fantasy Sim pages are on, for the menus (lib/headerPlace.ts placeMenuGroup). It asks the SAME reads the pages and the Sim home's
// tiles already use (lib/simHomePage.ts readSource): a read that answers, and is not a 404 or "unavailable", means the page is on; anything else,
// and anything not answered yet, means off, so a menu never draws a row and then takes it away. Pure: the platform passes the reads in.
import type { GauntletStateResponse } from "./simGauntlet.ts";
import { asGauntlet } from "./simGauntlet.ts";
import type { DailyTodayResponse } from "./simDaily.ts";
import type { SimSwitches } from "./headerPlace.ts";
import { readSource } from "./simHomePage.ts";
import type { LeagueHomeResponse } from "./simLeagues.ts";

export interface SimSwitchReads {
  daily: () => Promise<DailyTodayResponse>;
  gauntlet: () => Promise<GauntletStateResponse>;
}

/** The two account-wide switches, read the way the Sim home reads them. */
export async function readSimSwitches(reads: SimSwitchReads): Promise<Pick<SimSwitches, "daily" | "gauntlet">> {
  const [daily, gauntlet] = await Promise.all([
    readSource(reads.daily, (r) => (r.ok && r.day ? true : null)),
    readSource(reads.gauntlet, (r) => (asGauntlet(r) ? true : null)),
  ]);
  return { daily: daily.status === "on", gauntlet: gauntlet.status === "on" };
}

/** One league's chat switch: its home answer carries `chat.available` only while league chat is on (SimChatEntry draws nothing otherwise). */
export async function readChatSwitch(read: () => Promise<LeagueHomeResponse>): Promise<boolean> {
  const home = await readSource(read, (r) => (r.chat?.available === true ? true : null));
  return home.status === "on";
}
