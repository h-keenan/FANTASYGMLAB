import { cleanup, fireEvent, render } from "@testing-library/react";
import { appendFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REAL_ANSWERS } from "@/lib/realServerAnswers";

vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "tok", user: { id: "u1" } } }, error: null }) } } }));
vi.mock("@/lib/analytics", () => ({ trackClientError: vi.fn(), trackFeatureUse: vi.fn(), trackEvent: vi.fn() }));
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: nav.push }), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/" }));

import { SimLeagueScreens } from "./SimLeagueGame";

type Moment = "before" | "mid" | "settled" | "ended";
const MOMENTS: Moment[] = ["before", "mid", "settled", "ended"];
let moment: Moment = "before";

/** The league's own routes answered with what the real server said at this moment; nothing else is invented. */
function serve(url: string): unknown {
  const path = new URL(url, "http://x").pathname;
  const m = /^\/v1\/sim\/leagues\/[^/]+\/game(\/.*)?$/.exec(path);
  const a = REAL_ANSWERS[moment];
  if (!m) return /\/trades$/.test(path) ? (a.trades ?? { ok: true }) : { ok: true, reason: "" };
  const rest = m[1] ?? "";
  if (rest === "") return a.game;
  if (rest.startsWith("/players/")) return a.player ?? a.players;
  if (rest === "/players" && /status=available/.test(url)) return a.players_free;
  if (rest.startsWith("/teams/")) return a.team ?? { ok: false, reason: "not_available" };
  return a[rest.replace(/^\//, "").replace("league/rosters", "rosters")] ?? { ok: false, reason: "not_available" };
}

// What no real league's page may print: a raw missing value, or a number of the model a real league does not have.
export const BAD = [/undefined/, /\bnull\b/, /NaN/, /\[object/, /proj/i, /floor/i, /ceiling/i, /ADP/, /odds/i, /win chance/i, /\d% win/, /power/i, /strength/i, /grade/i, /FantasyCalc/i, /\b0\.0%/, /\b0%/, /Sleeper/i, /ESPN/i, /Scouting read/, /Fantasy Sim/, /Sim Season/, /vs expected/i, /expected/i, /projection/i]

function plain(): string {
  return (document.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

beforeEach(() => {
  nav.push.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(serve(String(url))), { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SCREENS = ["home", "team", "players", "league"] as const;

describe("a real league's pages, from the server's own answers", () => {
  for (const m of MOMENTS) {
    for (const screen of m === "ended" ? (["home", "league", "season"] as const) : SCREENS) {
      it(`${screen} ${m}: no empty label, no missing value, nothing of the simulated model`, async () => {
        moment = m;
        const id = (REAL_ANSWERS[m].game.game as { id: string }).id;
        render(<SimLeagueScreens id={id.replace(/^league:/, "")} screen={screen} fallback={<p>fallback page</p>} />);
        await settled();
        const text = plain();
        if (process.env.REAL_DUMP) appendFileSync(process.env.REAL_DUMP, `## ${screen} ${m}: ${text}\n`);
        for (const bad of BAD) expect(text, `${screen} ${m} shows ${bad}`).not.toMatch(bad);
      });
    }
  }
});

/** Taps something by its name (a regular expression over its accessible name or text), then waits for the page to finish drawing. */
async function tap(name: RegExp, nth = 0): Promise<boolean> {
  const hits = [...document.querySelectorAll<HTMLElement>("button, a, [role=button], [role=tab], [aria-label]")].filter(
    (el) => name.test(el.getAttribute("aria-label") ?? "") || (el.children.length < 6 && name.test(el.textContent ?? "")),
  );
  const el = hits[nth];
  if (!el) return false;
  fireEvent.click(el);
  await settled();
  return true;
}

const OPENED: Array<{ name: string; screen: (typeof SCREENS)[number] | "trades" | "season"; taps: RegExp[]; moments?: Moment[] }> = [
  { name: "a player's sheet", screen: "team", taps: [/^Open [A-Z]/] },
  { name: "a lineup row opened", screen: "team", taps: [/show details/] },
  { name: "the opponent's team sheet", screen: "home", taps: [/Open team|^Open .* FC$|Dogs|Auditors/] },
  { name: "the week recap story", screen: "home", taps: [/Week \d+ recap/], moments: ["settled"] },
  { name: "the claim sheet", screen: "players", taps: [/^Add$/] },
  { name: "a free agent's sheet", screen: "players", taps: [/^Open [A-Z]/] },
  { name: "the league's teams", screen: "league", taps: [/^Teams$/] },
  { name: "the league's scores", screen: "league", taps: [/^Scores$/] },
  { name: "the league's feed", screen: "league", taps: [/^Feed$/] },
  { name: "the league's players", screen: "league", taps: [/^Players$/] },
  { name: "the trades page", screen: "trades", taps: [] },
  { name: "the matchup sheet", screen: "home", taps: [/^Matchup$/] },
  { name: "the season arc sheet", screen: "home", taps: [/Season arc/] },
  { name: "the lineup picker", screen: "team", taps: [/show details/, /^Change/] },
  { name: "the season wrapped", screen: "season", taps: [/Season Wrapped|Wrapped/], moments: ["ended"] },
  { name: "the season review tabs", screen: "season", taps: [/^Awards$/, /^Stats$/, /^Standings$/], moments: ["ended"] },
];

describe("a real league's sheets and tabs", () => {
  for (const m of MOMENTS) {
    for (const o of OPENED) {
      if (!(o.moments ?? ["before", "mid", "settled"]).includes(m)) continue;
      it(`${o.name} ${m}: nothing of the simulated model`, async () => {
        moment = m;
        const id = (REAL_ANSWERS[m].game.game as { id: string }).id.replace(/^league:/, "");
        render(<SimLeagueScreens id={id} screen={o.screen} fallback={<p>fallback page</p>} />);
        await settled();
        for (const t of o.taps) {
          const hit = await tap(t);
          if (!hit && process.env.REAL_DUMP) appendFileSync(process.env.REAL_DUMP, `## MISSED ${t} ${o.name} ${m}: ${plain()}\n`);
          expect(hit, `${o.name}: nothing to tap for ${t}`).toBe(true);
        }
        const text = plain();
        if (process.env.REAL_DUMP) appendFileSync(process.env.REAL_DUMP, `## ${o.name} ${m}: ${text}\n`);
        for (const bad of BAD) expect(text, `${o.name} ${m} shows ${bad}`).not.toMatch(bad);
      });
    }
  }
});

/** Waits until the page has drawn everything it will draw: the lazy parts loaded, no loading line left, and the words stopped changing. */
async function settled(): Promise<void> {
  let last = "";
  let still = 0;
  for (let i = 0; i < 120 && still < 6; i++) {
    await new Promise((r) => setTimeout(r, 40));
    const now = plain();
    still = now === last && !/\bLoading\b/i.test(now) ? still + 1 : 0;
    last = now;
  }
}
