import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * One colour per team: a team crest is always drawn with the team's seat (its Sleeper roster_id, its Sim team id or the lobby's crest slot), so the
 * same team is the same colour on every page (lib/simCrest.ts, modules/sim/crest_slots.py). This scans every web and app component and fails when a
 * team crest (TeamAvatar, SimTeamLogo, SimTeamIdentity, SimScoreCrest, SimCrest, Crest kind="team") is mounted with no `seat` prop.
 *
 * A place that really cannot know a seat goes in ALLOWED below with the reason: the entry is the file and the tag, so a new crest in the same file
 * is still caught. People are not teams: a person is a SimPersonLogo / FriendCrest / Crest kind="person", coloured from the username.
 */
const ROOT = path.resolve(__dirname, "../../..");
const DIRS = [path.join(ROOT, "web-next/src"), path.join(ROOT, "mobile/src")];
const TAGS = ["TeamAvatar", "SimTeamLogo", "SimTeamIdentity", "SimScoreCrest", "SimCrest", "Crest"];

/** `file (relative to the repo)` -> `how the tag starts` -> why no seat can be known there. */
const ALLOWED: Record<string, Record<string, string>> = {
  "web-next/src/components/ui/MatchupModule.tsx": {
    "TeamAvatar name={name}": "the fallback when a caller passes no `sides`; both real callers pass sides with the roster id (matchupScoreSides, SimGameHome)",
  },
  "mobile/src/components/MatchupModule.tsx": {
    "TeamAvatar avatarId={null} name={name}": "the fallback when a caller passes no `sides`; the real callers pass sides with the roster id",
  },
};

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) return f === "node_modules" || f === ".next" ? [] : walk(p);
    return /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });

/** The text of each opening tag of `name` in `src` (balanced over braces and quotes), so a tag that runs over several lines is read whole. */
function tags(src: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${name}(?=[\\s/>])`, "g");
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 0;
    let i = m.index + 1;
    let quote = "";
    for (; i < src.length; i += 1) {
      const c = src[i];
      if (quote) {
        if (c === quote && src[i - 1] !== "\\") quote = "";
      } else if (depth === 0 && (c === '"' || c === "'")) quote = c;
      else if (c === "{") depth += 1;
      else if (c === "}") depth -= 1;
      else if (depth === 0 && c === ">") break;
    }
    out.push(src.slice(m.index, i + 1));
  }
  return out;
}

const isTeamCrest = (name: string, tag: string) => name !== "Crest" || /\bkind=(?:"team"|'team'|\{"team"\})/.test(tag);
const hasSeat = (tag: string) => /\bseat=/.test(tag) || /\{\.\.\./.test(tag);
const norm = (tag: string) => tag.replace(/\s+/g, " ");

describe("every team crest is drawn with its seat", () => {
  const missing: string[] = [];
  const used = new Set<string>();
  for (const dir of DIRS) {
    for (const file of walk(dir)) {
      const rel = path.relative(ROOT, file);
      const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
      for (const name of TAGS) {
        for (const tag of tags(src, name)) {
          if (!isTeamCrest(name, tag) || hasSeat(tag)) continue;
          const allowed = Object.keys(ALLOWED[rel] ?? {}).find((k) => norm(tag).startsWith(`<${k}`));
          if (allowed) used.add(`${rel}|${allowed}`);
          else missing.push(`${rel}: ${norm(tag).slice(0, 120)}`);
        }
      }
    }
  }
  it("no team crest is mounted without a seat (or an allowlisted reason)", () => {
    expect(missing).toEqual([]);
  });
  it("every allowlist entry is still needed and says why", () => {
    const listed = Object.entries(ALLOWED).flatMap(([file, tagMap]) => Object.entries(tagMap).map(([k, why]) => ({ key: `${file}|${k}`, why })));
    expect(listed.filter((e) => !used.has(e.key)).map((e) => e.key)).toEqual([]);
    expect(listed.filter((e) => e.why.length < 20).map((e) => e.key)).toEqual([]);
  });
});
