import { expect, test } from "vitest";

import {
  ARCHIVE_COPY,
  UNKNOWN_PROVIDER,
  activeLeagues,
  isMissingArchiveColumn,
  savedLeagueColumns,
  archiveConfirmBody,
  archiveConfirmTitle,
  archivedFootnote,
  archivedLeagues,
  archivedSectionTitle,
  leagueProviderName,
  readSavedLeagues,
  showArchivedSection,
} from "./archivedLeagues";

const rows = [
  { league_id: "a", archived_at: null },
  { league_id: "b" },
  { league_id: "c", archived_at: "2026-12-01T00:00:00Z" },
];

test("provider name comes from the league id", () => {
  expect(leagueProviderName("1180112345678901234")).toBe("Sleeper");
  expect(leagueProviderName("espn:1:2026")).toBe("ESPN");
  expect(leagueProviderName("yahoo:9:2026")).toBe("Yahoo");
  expect(leagueProviderName("weird:1")).toBe(UNKNOWN_PROVIDER);
  expect(leagueProviderName("")).toBe(UNKNOWN_PROVIDER);
  expect(leagueProviderName(undefined)).toBe(UNKNOWN_PROVIDER);
});

test("confirm copy names the real provider, never hardcodes Sleeper", () => {
  expect(archiveConfirmTitle("Dynasty Degens")).toBe("Archive Dynasty Degens?");
  expect(archiveConfirmBody("123")).toBe(
    "It leaves Today and your lists. Your history is kept and nothing changes on Sleeper. You can restore it anytime.",
  );
  expect(archiveConfirmBody("espn:1:2026")).toMatch(/nothing changes on ESPN\./);
  expect(archiveConfirmBody("mystery")).toMatch(/nothing changes on your league account\./);
  expect(JSON.stringify(ARCHIVE_COPY)).not.toContain("\u2014");
});

test("footnote follows the providers of the archived leagues", () => {
  expect(archivedFootnote(["1", "2"])).toBe("Archiving only hides a league here. Your Sleeper account is untouched.");
  expect(archivedFootnote(["1", "espn:2:2026"])).toBe("Archiving only hides a league here. Your Sleeper and ESPN accounts are untouched.");
  expect(archivedFootnote(["1", "espn:2:2026", "yahoo:3:2026"]), "Archiving only hides a league here. Your Sleeper).toBe(ESPN and Yahoo accounts are untouched.");
  expect(archivedFootnote(["zzz"])).toBe("Archiving only hides a league here. Your league account is untouched.");
  expect(archivedFootnote([])).toBe("Archiving only hides a league here. Your league account is untouched.");
});

test("section title and visibility", () => {
  expect(archivedSectionTitle(2)).toBe("Archived (2)");
  expect(showArchivedSection(0)).toBe(false);
  expect(showArchivedSection(1)).toBe(true);
});

test("rows without archived_at are active", () => {
  expect(activeLeagues(rows).map((r) => r.league_id)).toEqual(["a", "b"]);
  expect(archivedLeagues(rows).map((r) => r.league_id)).toEqual(["c"]);
  expect(activeLeagues(null)).toEqual([]);
});

test("columns add archived_at unless known missing", () => {
  expect(savedLeagueColumns("league_id", true)).toBe("league_id, archived_at");
  expect(savedLeagueColumns("league_id", false)).toBe("league_id");
});

test("a missing column is recognised, other errors are not", () => {
  expect(isMissingArchiveColumn({ code: "42703", message: "x" })).toBe(true);
  expect(isMissingArchiveColumn({ message: "column saved_leagues.archived_at does not exist" })).toBe(true);
  expect(isMissingArchiveColumn(new Error("down"))).toBe(false);
  expect(isMissingArchiveColumn(null)).toBe(false);
});

test("reads keep only active rows and ask for archived_at", async () => {
  const seen: boolean[] = [];
  const run = async (withArchivedAt: boolean) => {
    seen.push(withArchivedAt);
    return { data: [{ league_id: "a", archived_at: null }, { league_id: "c", archived_at: "2026-12-01" }, { league_id: "b" }], error: null };
  };
  const active = await readSavedLeagues<{ league_id: string }>(run);
  expect(active.data?.map((r) => r.league_id)).toEqual(["a", "b"]);
  const archived = await readSavedLeagues<{ league_id: string }>(run, "archived");
  expect(archived.data?.map((r) => r.league_id)).toEqual(["c"]);
  expect(seen).toEqual([true, true]);
});

test("before the column exists every league is active and none is archived", async () => {
  const calls: boolean[] = [];
  const run = async (withArchivedAt: boolean) => {
    calls.push(withArchivedAt);
    return withArchivedAt
      ? { data: null, error: { code: "42703", message: "column saved_leagues.archived_at does not exist" } }
      : { data: [{ league_id: "a" }], error: null };
  };
  expect((await readSavedLeagues(run)).data).toEqual([{ league_id: "a" }]);
  expect((await readSavedLeagues(run, "archived")).data).toEqual([]);
  expect(calls).toEqual([true, false, true, false]);
});

test("a real failure still surfaces and is not retried", async () => {
  const calls: boolean[] = [];
  const run = async (withArchivedAt: boolean) => {
    calls.push(withArchivedAt);
    return { data: null, error: { message: "down" } };
  };
  const res = await readSavedLeagues(run);
  expect(res.error).toBeTruthy();
  expect(calls).toEqual([true]);
});
