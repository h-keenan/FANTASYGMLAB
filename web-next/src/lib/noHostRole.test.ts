import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { lobbyGoneCopy, lobbyStatusNote } from "./simLobby";

// The person who runs a friends league is the commissioner, everywhere people can read it (web and app). Field names (is_host, host_user_id),
// code identifiers and comments keep "host"; this scans the words a screen can show: string literals and JSX text.
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOTS = [path.resolve(here, ".."), path.resolve(here, "../../../mobile/src")];
// Not a role: a machine ("Host-local only" on the founder analytics page), fixture data, and generated server answers.
const SKIP = /\.test\.|FounderAnalytics|founderAnalytics|ServerAnswers|Fixtures|legalContent|\.json$|\.css$/;
const HOST = /\bhosts?\b/i;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : files(full);
    return /\.(ts|tsx)$/.test(name) && !SKIP.test(full) ? [full] : [];
  });
}

function shownText(source: string): string[] {
  const out: string[] = [];
  for (const line of source.split("\n")) {
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) continue;
    const code = line.replace(/\/\/ .*$/, "");
    for (const m of code.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`|>([^<>{}]+)</g)) out.push(m[1] ?? m[2] ?? m[3] ?? m[4] ?? "");
  }
  // A template's ${host} is a variable holding a name, not a word a person reads.
  return out.map((s) => s.replace(/\$\{[^}]*\}/g, "")).filter((s) => / /.test(s) || /^[A-Z][a-z]+$/.test(s));
}

describe("no screen calls the league's organiser a host", () => {
  it("no string literal or JSX text on web or in the app says host as a word", () => {
    const hits = ROOTS.flatMap((root) => files(root).flatMap((f) => shownText(readFileSync(f, "utf8")).filter((s) => HOST.test(s) && !/hostname|localhost|exp\.host/.test(s)).map((s) => `${path.relative(root, f)}: ${s}`)));
    expect(hits).toEqual([]);
  });

  it("the lobby lines a member reads say commissioner", () => {
    const base = { started: false, ai_seats: 2, can_start: true };
    for (const is_host of [true, false]) expect(lobbyStatusNote({ ...base, is_host })).not.toMatch(HOST);
    expect(lobbyStatusNote({ ...base, is_host: false })).toMatch(/commissioner/);
    for (const gone of ["never_found", "deleted"] as const) {
      const copy = lobbyGoneCopy(gone);
      expect(`${copy.title} ${copy.subtitle}`).not.toMatch(HOST);
    }
  });
});
