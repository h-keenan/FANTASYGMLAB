#!/usr/bin/env node
// Guard for the shared verdict colour standard (UI audit batch C, docs/ui-patterns.md "Verdict colours").
// Every win %, odds figure and verdict is coloured by the ONE map in lib/verdictTone.ts (via verdictToneCss.ts on web,
// verdictToneTheme.ts in the app). A verdict sentence is neutral text; semantic colour is only on small chips. This
// fails CI when a line that talks about a win chance, odds, probability or verdict hard-codes a semantic or red colour:
//
//   1. a semantic token (var(--color-danger|success|warning), colors.danger|success|successText|successFill|warning) on the same
//      line as winPercent / winChance / odds / probability / verdict / favored words;
//   2. a raw red hex (#ef4444, #dc2626, #f87171, #b91c1c, ...) on such a line;
//   3. an inline win-percent threshold ladder (winPercent >= 55 ? "success" ...) instead of percentBand;
//   4. a value delta (gain / balance / edge / net value / margin) coloured danger or tone "danger" (a negative delta is muted);
//   5. a card accent stripe chosen with a ternary that can turn red;
//   9. a Give / "You give" label coloured danger (Give is neutral grey);
//
// A line that already goes through the map (probabilityBand, percentBand, verdictBand, bandColor, bandColorVar,
// probabilityColor*, percentColor*, verdictColor*, bandSimTone, bandCompactTone) is fine. Use `// verdict-color-ok: reason`
// on the line (or the line above) only for a real non-verdict meaning that merely mentions one of the words.
//
// Usage: node scripts/check_verdict_colors.mjs   (exit 1 on any violation)
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TREES = ["web-next/src", "mobile/src"];
const SKIP_FILE = /(verdictTone(Css|Theme)?\.ts|check_verdict_colors|verdictColors?\.test|\.test\.|theme\.ts|globals\.css|design_tokens|\.generated\.)/;

const WORDS = /\b(win(?:Pct|Percent|Prob\w*|Chance)|odds|probab\w*|verdict\w*|favou?red|onTrack|title_probability|playoff_probability)\b|win_prob|winprob/i;
const SEMANTIC = /var\(--color-(danger|success|warning)\)|\bcolors\.(danger|success|successText|successFill|warning)\b/;
const RED_HEX = /#(ef4444|dc2626|f87171|b91c1c|ff3b30|e11d48|f43f5e|ff4d4f)\b/i;
const LADDER = /(winPercent|winPct|\bpct|\bwp|probability)\s*(>=|<=|>|<)\s*[\d.]+\s*\?\s*["'](success|danger|warning)["']/;
const MAPPED = /(probabilityBand|percentBand|verdictBand|deltaBand|bandColor|bandColorVar|probabilityColor|percentColor|verdictColor|probabilityColorVar|percentColorVar|verdictColorVar|bandSimTone|bandCompactTone)/;
const OK = /verdict-color-ok/;
// A value DELTA (trade gain / balance / edge / net value / margin) is not a verdict: a negative one is muted with an arrow
// ("You give up 747"), never red. The 2026-11 GM Plan "-747" in red slipped past rules 1-3 because that line said "gain" and
// tone "danger" (a compact-tone string literal, not a var(--color-*) token) and never used a verdict / odds word.
const DELTA_WORDS = /\b(gain|gainColor|balanceColor|tradeGain|trade_gain|netValue|net_value|netPts|netPoints|net_points\w*|pointsDelta)\b/i;
// Trade History (2026-11-17) slipped through because its red lived on a tone ternary (netPts < 0 ? "danger") with the delta
// named netPts (not in DELTA_WORDS) and its stripe came from a mapped helper (verdictToneColorVar). Two general rules:
//   6. a negative-sign ternary that yields danger (x < 0 ? "danger", delta < 0 ? colors.danger): a loss is muted;
//   7. an accent stripe fed by a verdict helper (accent = verdictColor(...)): one calm stripe, the verdict lives on a chip.
//   8. the "You send" side of a trade package coloured danger (ExchangeSide dot / total): the user's own side is neutral grey.
// Rule 6 covers the trade / track-record surfaces (other surfaces, e.g. live scoring, have their own meaning for a negative).
const TRADE_FILE = /(Trade|TrackRecord|trackRecord)/;
const NEGATIVE_DANGER = /<\s*0\s*\?\s*(["']danger["']|var\(--color-danger\)|colors\.danger)/;
const STRIPE_VERDICT = /\baccent\s*[=:]\s*\{?[^;]*\bverdict\w*(ColorVar|Color|Tone)\w*\s*\(/i;
const DANGER_TONE = /(["'])danger\1|var\(--color-danger\)|\bcolors\.danger\b/;
// A card / module accent stripe chosen with a ternary that can turn it red (accent = x ? danger : accent): one calm stripe;
// the reason (an injury) is said in the text or a small chip.
const STRIPE_DANGER = /\baccent\s*=\s*\{?[^;]*injur[^;]*\?[^;]*(var\(--color-danger\)|colors\.danger|["']danger["'])/i;

const SEND_DANGER = /(You (?:send|sent)\b|side\s*===\s*['"]send['"]).*(var\(--color-danger\)|colors\.danger\b)/;
// The trade picker header / side-summary dot for the user's own side (2026-11-18): the dot colour came from a tone prop
// ("danger" for You send) mapped with a ternary, so the line never said "You send" and slipped past rule 8. Two shapes:
//   10a. a tone === "danger" ternary that yields the red token (tone === "danger" ? var(--color-danger) : ...);
//   10b. a side === "send" ternary that yields the red token (side === 'send' ? colors.danger : ...).
// The send side is neutral grey (a sideDotColor helper maps tone "danger" to the muted token).
const TONE_DANGER_RED = /\btone\s*===?\s*["']danger["']\s*\?\s*["'`]?(var\(--color-danger\)|colors\.danger\b)/;
const SIDE_SEND_RED = /\b\w*[sS]ide\s*===?\s*["']send["']\s*\?\s*["'`]?(var\(--color-danger\)|colors\.danger\b)/;

// A "Give" / "You give" label (or its dot: side === "give" ? "var(--color-danger)") is neutral grey ("Get" may stay green): giving a player is not a loss verdict, so it is never red.
const GIVE_LABEL = />\s*(You give|Give)\s*<|["'`]You give["'`]|\bside\s*===?\s*["']give["']\s*\?\s*(["']danger["']|["'`]?var\(--color-danger\)|colors\.danger)/;

// A grade / verdict TONE key mapped to a danger / red token (tone === "risk" ? var(--color-danger), risk: colors.danger,
// { risk: "var(--color-danger)" }): the product rule is no red verdicts, so risk / decline / negative read amber via
// toneToken (verdictTone.ts). Found in the 2026-11 band-aid audit: managerTendencies mapped risk -> red while
// leagueRecapsPresentation mapped it amber.
const TONE_KEY = /["']?\b(risk|decline|didnt_pan_out)\b["']?/i;
const DANGER_TOKEN = new RegExp(`var\\(--color-danger\\)|\\bcolors\\.danger\\b|${RED_HEX.source}`, "i");
const TONE_KEY_RED = new RegExp(`${TONE_KEY.source}[^\\n]*?(?:${DANGER_TOKEN.source})`, "i");
// In the grade-tone files themselves even the "danger" slug is a red verdict (it is rendered red by the caller).
const GRADE_TONE_FILE = /(managerTendencies|sharedTrades|leagueRecaps\w*|gradeTone\w*)\.(ts|tsx)$/;
const TONE_KEY_DANGER_SLUG = new RegExp(`${TONE_KEY.source}[^\\n]*?["']danger["']`, "i");

// Usage / role-flag / league-pulse / workload negatives (2026-11 free-pro audit C10): a falling usage trend, a shrinking-role flag, a
// cold streak or a "cooling" workload is a caution, not a red verdict, so it reads amber / muted via toneToken (verdictTone.ts).
//   11a. a ternary whose false branch is red on a usage / flag / pulse / trend / workload line (rising ? success : danger);
//   11b. tone === "negative" mapped to the red token;
//   11c. a workload word keyed to the red token (cooling: colors.danger);
//   11d. a usage tone function returning "danger".
const RED_TOKEN = /(["'`])danger\1|var\(--color-danger\)|\bcolors\.danger\b|pqv-chip--danger|pqv-stat-tile--danger/;
const USAGE_WORDS = /\b(flag\.tone|usage_flag|usage\w*|pulse|workload\w*|trend\w*|trending\w*|rising|streak\w*)\b/i;
const USAGE_FALSE_BRANCH_RED = new RegExp(`\\?[^:?]*:\\s*[^;]*?(?:${RED_TOKEN.source})`);
const NEGATIVE_TONE_RED = new RegExp(`["']negative["']\\s*(?:\\?|\\)\\s*return)\\s*[^:]*?(?:${RED_TOKEN.source})`);
const WORKLOAD_KEY_RED = new RegExp(`\\b(cooling|fragile|blocked|falling|declining|decreasing|shrinking)\\b["']?\\s*:\\s*[^,]*?(?:${RED_TOKEN.source})`);
const USAGE_FILE = /(usage|Usage|playerQuickViewPresentation)/;
const USAGE_TONE_RETURN_RED = /return\s+["']danger["']/;

// Matchup lineup lead / margin / "NOW" pills (2026-11-19): a trailing margin was a green-or-red ternary (value > 0 ? success : danger).
// A trailing side is muted, never red.
// Player detail chips (2026-12-16): the usage-trend fill was dangerMuted and the age factor text was colors.danger when negative.
// A falling trend / negative age factor is a caution (amber, the delta-down token), never red: no sign ternary to a red token
// and no rising / up ternary to a red fill in the player profile files.
const PLAYER_FILE = /Player(Detail|Profile|Usage|HeroHeader|QuickView)/;
const RISING_RED_FILL = /\b(rising|isUp|up)\s*\?[^:]*:\s*(colors\.dangerMuted|colors\.danger|var\(--color-danger(?:-soft)?\))/;
const LEAD_FILE = /Matchup(Lineup|Module|Content)/;
const LEAD_SIGN_RED = />\s*0\s*\?[^:]*:\s*["'`]?(var\(--color-danger\)|colors\.danger\b)/;

// Colour with meaning (2026-12-04): tier / grade / delta-down / category / team colour tokens can never be red. A tier or grade is "how
// good" (one-hue ice ramp, green to slate), a team colour is decoration, a category is a module tint, a decline is amber. Scans the token
// DEFINITIONS (globals.css, mobile theme.ts, playerTier.ts, teamColors.ts, shareCard tokens) for a red-ish colour on such a token, and
// every file for a tier / grade token or helper mapped to a danger token.
const TOKEN_DEF = /(--color-(?:tier|grade|cat|delta-down|delta-flat)[\w-]*|--tm|\b(?:grade|tier|cat|delta)[A-Z]\w*|\b(?:generational|elite|impact_starter|starter|contributor|committee_role|depth_developmental)\b)["']?:\s*["']?(#[0-9a-fA-F]{6}|hsl\(\s*\d+(?:\.\d+)?\s+\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?%\s*\))/g;
const TEAM_DEF = /\b([A-Z]{2,3}):\s*["']?(hsl\(\s*\d+(?:\.\d+)?\s+\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?%\s*\)|#[0-9a-fA-F]{6})/g;
const TOKEN_FILE = /(globals\.css|theme\.ts|playerTier\.ts|teamColors\.ts|shareCard\/tokens\.ts|design_tokens\.py)$/;
const TIER_GRADE_DANGER = /(--color-(?:tier|grade)[\w-]*|\b(?:tier|grade)[A-Za-z]*(?:Color|Tone|Token)\w*)[^\n]*(var\(--color-danger\)|colors\.danger\b|["']danger["'])/i;

function toHsl(value) {
  const m = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(value);
  if (m) return { h: Number(m[1]), s: Number(m[2]) / 100, l: Number(m[3]) / 100 };
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  const l = (mx + mn) / 2;
  if (!d) return { h: 0, s: 0, l };
  const sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return { h, s: sat, l };
}

/** True for a red-reading colour: hue within 12 degrees of red (or the red-orange 12-22 band at high saturation), clearly saturated, not near black / white. */
export function isRedLike(value) {
  const { h, s, l } = toHsl(value);
  if (s < 0.3 || l < 0.15 || l > 0.85) return false;
  return h >= 348 || h <= 12 || (h <= 22 && s >= 0.7);
}

export function scanTokenText(rel, text) {
  const problems = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (OK.test(line) || (i > 0 && OK.test(lines[i - 1]))) return;
    if (TOKEN_FILE.test(rel)) {
      for (const m of line.matchAll(TOKEN_DEF)) {
        if (isRedLike(m[2])) problems.push(`${rel}:${i + 1}: tier / grade / category / team / delta token ${m[1]} is red (${m[2]}); tiers and grades run ice-blue to slate or green to slate, a decline is amber, a team colour is a desaturated tint (red teams map to rose-mauve)`);
      }
    }
    if (/playerTier\.ts$/.test(rel)) {
      for (const m of line.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        if (isRedLike(m[0])) problems.push(`${rel}:${i + 1}: a tier colour is red (${m[0]}); the tier ramp is one ice hue (mint to slate), never red`);
      }
    }
    if (/teamColors\.ts$/.test(rel)) {
      for (const m of line.matchAll(TEAM_DEF)) {
        if (isRedLike(m[2])) problems.push(`${rel}:${i + 1}: team colour ${m[1]} is red (${m[2]}); team colour is decoration only and red-primary teams map to the rose-mauve tint (hsl 338 26% 58%)`);
      }
    }
    if (/simCrest\.ts$/.test(rel)) {
      for (const m of line.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        if (isRedLike(m[0])) problems.push(`${rel}:${i + 1}: a sim team crest colour is red (${m[0]}); crest palettes follow the team-colour rule (no red: a red primary is the dusty rose #b0788c, hsl 338 26% 58%)`);
      }
    }
    if (TIER_GRADE_DANGER.test(line)) problems.push(`${rel}:${i + 1}: a tier / grade colour is mapped to a danger (red) token (${line.trim().slice(0, 80)}); use the grade ramp (--color-grade-*) or tier ramp (--color-tier-*)`);
  });
  return problems;
}

// Fantasy Sim results (2026-12-04): a loss, elimination, missed playoffs, a losing streak, a long shot, a declined offer or a dropped /
// given player is slate or amber, never red. PR #2309 still shipped a red "LOSS" headline and red score on the recap result page,
// red "Dropping" text and red loss tints on the Home matchup rows. Three shapes in any sim file (Sim*.tsx, sim*.ts):
//   12a. a line that names a loss / elimination / streak / drop / give / reject and yields a red token (a tone "danger", a
//        var(--color-danger), colors.danger): route it through the sim tone helpers (simResultTone, simStreakTone, ...) or text-secondary;
//   12b. a case "loss" / "eliminated" / "out" / "missed" / "drop" / "give" whose return, a few lines down, is "danger";
//   12c. bandSimTone( (its bad band is danger): sim code uses bandSimNoRedTone (a long shot is amber).
// Injuries and error notices are not results, so they keep danger (their lines do not name a result word).
const SIM_FILE = /(^|\/)[Ss]im[A-Za-z]*\.tsx?$/;
const SIM_RESULT_WORDS = /\b(loss|lose|loses|lost|loser|losing|eliminat\w*|streak\w*|reject\w*|dropping|drops?|give|missed)\b|\bw\.result\b|["']L["']|\bsad\b|\.tone\s*===\s*["']bad["']|\bbanner\.tone\b/i;
const SIM_RED = /(["'`])danger\1|var\(--color-danger\)|\bcolors\.danger\b/;
const SIM_CASE_NEG = /\bcase\s+["'](loss|lost|lose|eliminated|out|missed|drop|give|reject\w*)["']\s*:/;
const SIM_RETURN_DANGER = /\breturn\s+["']danger["']|tone:\s*["']danger["']/;
const SIM_BAND_RED = /\bbandSimTone\s*\(/;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.(tsx?|css)$/.test(name)) yield full;
  }
}

export function scanText(rel, text) {
  const problems = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (OK.test(line) || (i > 0 && OK.test(lines[i - 1]))) return;
    if (SIM_FILE.test(rel)) {
      if (SIM_RESULT_WORDS.test(line) && SIM_RED.test(line) && !/\binj\w*/i.test(line)) {
        problems.push(`${rel}:${i + 1}: a sim loss / elimination / streak / drop / give is red (${line.trim().slice(0, 80)}); a loss is slate or amber: use simResultTone / simStreakTone (muted) or text-secondary, never red`);
        return;
      }
      if (SIM_CASE_NEG.test(line) && lines.slice(i + 1, i + 4).some((l) => SIM_RETURN_DANGER.test(l) && !/\bcase\b/.test(l.split(SIM_RETURN_DANGER)[0]))) {
        const next = lines.slice(i + 1, i + 4);
        const stop = next.findIndex((l) => /\bcase\b|\bdefault\b/.test(l));
        if ((stop === -1 ? next : next.slice(0, stop)).some((l) => SIM_RETURN_DANGER.test(l))) {
          problems.push(`${rel}:${i + 1}: a sim loss / out / drop / give case returns danger (red); return "muted" or "warning"`);
          return;
        }
      }
      if (SIM_BAND_RED.test(line)) {
        problems.push(`${rel}:${i + 1}: bandSimTone can return danger (red) in a sim file; use bandSimNoRedTone (a long shot is amber)`);
        return;
      }
    }
    if (TONE_KEY_RED.test(line) || (GRADE_TONE_FILE.test(rel) && TONE_KEY_DANGER_SLUG.test(line))) {
      problems.push(`${rel}:${i + 1}: a risk / decline tone maps to a red token (${line.trim().slice(0, 80)}); use toneToken from verdictTone.ts (risk is amber, never red)`);
      return;
    }
    if (
      (USAGE_WORDS.test(line) && USAGE_FALSE_BRANCH_RED.test(line)) ||
      NEGATIVE_TONE_RED.test(line) ||
      WORKLOAD_KEY_RED.test(line) ||
      (USAGE_FILE.test(rel) && USAGE_TONE_RETURN_RED.test(line))
    ) {
      problems.push(`${rel}:${i + 1}: a usage / flag / pulse / workload negative is red (${line.trim().slice(0, 80)}); a decline is a caution: use toneToken / toneColorVar (amber), never red`);
      return;
    }
    if (PLAYER_FILE.test(rel) && (NEGATIVE_DANGER.test(line) || RISING_RED_FILL.test(line))) {
      problems.push(`${rel}:${i + 1}: a negative age factor / falling usage trend is red (${line.trim().slice(0, 80)}); a decline is amber (colors.deltaDown / colors.warningMuted), never red`);
      return;
    }
    if (LEAD_FILE.test(rel) && LEAD_SIGN_RED.test(line)) {
      problems.push(`${rel}:${i + 1}: a lead / margin value turns red when negative (${line.trim().slice(0, 80)}); trailing is muted, only leading may be green`);
      return;
    }
    if (LADDER.test(line)) {
      problems.push(`${rel}:${i + 1}: inline probability threshold ladder; use percentBand / probabilityBand from verdictTone.ts`);
      return;
    }
    if (GIVE_LABEL.test(line) && DANGER_TONE.test(line)) {
      problems.push(`${rel}:${i + 1}: a Give / "You give" label is coloured red (${line.trim().slice(0, 80)}); Give is neutral grey, only Get may be green`);
      return;
    }
    if (STRIPE_DANGER.test(line)) {
      problems.push(`${rel}:${i + 1}: card accent stripe can turn red (${line.trim().slice(0, 80)}); one calm stripe, say the reason in text or a chip`);
      return;
    }
    if (TRADE_FILE.test(rel) && NEGATIVE_DANGER.test(line)) {
      problems.push(`${rel}:${i + 1}: a negative value is coloured red (${line.trim().slice(0, 80)}); a loss is muted ("Down 12" chip), never red`);
      return;
    }
    if (SEND_DANGER.test(line)) {
      problems.push(`${rel}:${i + 1}: the send side of a trade is coloured red (${line.trim().slice(0, 80)}); the user's own side is neutral grey`);
      return;
    }
    // A full semantic tone map (tone === 'success' ? ... : tone === 'danger' ? ...) is not a side dot: only the two-way ternary is flagged.
    if (TRADE_FILE.test(rel) && ((TONE_DANGER_RED.test(line) && (line.match(/\btone\s*===?/g) || []).length === 1) || SIDE_SEND_RED.test(line))) {
      problems.push(`${rel}:${i + 1}: a trade side dot maps tone "danger" / the send side to red (${line.trim().slice(0, 80)}); the user's own side is neutral grey (use the sideDotColor helper)`);
      return;
    }
    if (STRIPE_VERDICT.test(line)) {
      problems.push(`${rel}:${i + 1}: accent stripe fed by a verdict colour (${line.trim().slice(0, 80)}); one calm stripe, put the verdict on a chip`);
      return;
    }
    if (DELTA_WORDS.test(line) && DANGER_TONE.test(line) && !/deltaBand|bandCompactTone/.test(line)) {
      problems.push(`${rel}:${i + 1}: a value delta is coloured red (${line.trim().slice(0, 80)}); use deltaBand (green up, muted down) from verdictTone.ts`);
      return;
    }
    if (MAPPED.test(line)) return;
    if (WORDS.test(line) && RED_HEX.test(line)) {
      problems.push(`${rel}:${i + 1}: hard-coded red on a verdict / probability line (${line.trim().slice(0, 80)}); use the shared verdict map`);
    } else if (WORDS.test(line) && SEMANTIC.test(line)) {
      problems.push(`${rel}:${i + 1}: hard-coded semantic colour on a verdict / probability line (${line.trim().slice(0, 80)}); use the shared verdict map`);
    }
  });
  return problems;
}

export function scan() {
  const problems = [];
  for (const tree of TREES) {
    for (const file of walk(path.join(ROOT, tree))) {
      const rel = path.relative(ROOT, file);
      const text = readFileSync(file, "utf8");
      if (!/\.test\./.test(rel)) problems.push(...scanTokenText(rel, text));
      if (SKIP_FILE.test(rel)) continue;
      problems.push(...scanText(rel, text));
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = scan();
  if (problems.length) {
    console.error(`Verdict colour check failed (${problems.length}):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log("Verdict colour check passed.");
}
