import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// THE one-look guard (docs/ui-patterns.md "One look"). Screens and components take their sizes, radii, paddings and card surfaces from
// theme.ts (FS, fontWeights, radii, spacing, layout) and the kit (GlassCard, ListRow, StatTiles ...), never from numbers of their own.
//
//   1. CONVERTED files (the list below) must contain none of the four kinds of raw value. They are the system's own pieces and the
//      four proof screens' building blocks; a number creeping back into one of them fails this test.
//   2. Every other file is counted. The totals may only go DOWN: lib/oneLookBaseline.json holds today's counts, this test fails when a
//      count goes up (a new raw value) AND when it goes down without the baseline being lowered (so the ratchet only tightens).
//      Convert a file, add it to CONVERTED, run `node --experimental-strip-types src/lib/oneLookGuard.test.ts --write` to lower the baseline.
//
// The four kinds: raw `fontSize: N`, raw `borderRadius: N` (N > 3; 1-3 draws a hairline bar), raw padding/margin `N` (N > 2), and a
// rival card (a style that gives a surface its own `backgroundColor: colors.glass|surface|surfaceSolid` AND its own borderRadius).

const SRC = fileURLToPath(new URL('..', import.meta.url).href);
const BASELINE_PATH = fileURLToPath(new URL('./oneLookBaseline.json', import.meta.url).href);

/** Files that are fully on the system. Add a file here when it is converted; never remove one. */
/** The files allowed to draw a surface: the card, the tile, and the four controls (chip, segmented track, button, tab strip, input). Everything else reuses them. */
const SURFACE_OWNERS: readonly string[] = ['components/GlassCard.tsx', 'components/StatTiles.tsx', 'components/Chip.tsx', 'components/SegmentedControl.tsx', 'components/Button.tsx', 'components/Tabs.tsx', 'components/Input.tsx'];

export const CONVERTED: readonly string[] = [
  'components/StatTiles.tsx',
  'components/GlassCard.tsx',
  'components/AnimatedCard.tsx',
  'components/AccentCard.tsx',
  'components/AppBackground.tsx',
  'components/HeroCard.tsx',
  'components/PlayerHero.tsx',
  'components/DecisionFitCard.tsx',
  'components/SheetChrome.tsx',
  'components/PositionBadge.tsx',
  // The four proof screens and the parts they are built from.
  'screens/DashboardScreen.tsx',
  'screens/MyTeamScreen.tsx',
  'screens/WaiversScreen.tsx',
  'components/TodayHome.tsx',
  'components/TodayOverview.tsx',
  'components/TodayMatchupCard.tsx',
  'components/ScoreCard.tsx',
  'components/VersusRow.tsx',
  'components/desk/PhotoCard.tsx',
  'components/desk/DeskParts.tsx',
  'components/PlayerQuickViewSheet.tsx',
  'components/WaiverRecommendationCard.tsx',
  'components/CompactModule.tsx',
  'components/ExpandHeader.tsx',
  'components/ListRow.tsx',
  'components/SectionHeading.tsx',
  'components/MetricCard.tsx',
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

export interface Counts {
  fontSize: number;
  borderRadius: number;
  padding: number;
  rivalCard: number;
}

export function countFile(src: string, rel = ''): Counts {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const fontSize = (code.match(/\bfontSize:\s*\d+/g) ?? []).length;
  const borderRadius = [...code.matchAll(/\b(?:border(?:Top|Bottom)?(?:Left|Right)?Radius):\s*(\d+)/g)].filter((m) => Number(m[1]) > 3).length;
  const padding = [...code.matchAll(/\b(?:padding|margin)(?:Horizontal|Vertical|Top|Bottom|Left|Right)?:\s*(\d+)/g)].filter((m) => Number(m[1]) > 2).length;
  let rivalCard = 0;
  for (const block of code.match(/\{[^{}]*\}/g) ?? []) {
    if (!SURFACE_OWNERS.includes(rel) && /backgroundColor:\s*colors\.(?:glass|surface|surfaceSolid)\b/.test(block) && /borderRadius:/.test(block) && !/borderRadius:\s*radii\.pill/.test(block)) rivalCard += 1;
  }
  return { fontSize, borderRadius, padding, rivalCard };
}

function measure() {
  const converted: Record<string, Counts> = {};
  const total: Counts = { fontSize: 0, borderRadius: 0, padding: 0, rivalCard: 0 };
  for (const file of walk(SRC)) {
    const rel = relative(SRC, file);
    const counts = countFile(readFileSync(file, 'utf8'), rel);
    if (CONVERTED.includes(rel)) converted[rel] = counts;
    else for (const k of Object.keys(total) as (keyof Counts)[]) total[k] += counts[k];
  }
  return { converted, total };
}

if (process.argv.includes('--write')) {
  const { total } = measure();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (await import('node:fs')).writeFileSync(BASELINE_PATH, `${JSON.stringify(total, null, 2)}\n`);
  console.log('baseline written', total);
}

test('converted files hold no raw font size, radius, padding or rival card', () => {
  const { converted } = measure();
  for (const rel of CONVERTED) {
    assert.ok(converted[rel], `${rel} is in CONVERTED but does not exist`);
    assert.deepEqual(converted[rel], { fontSize: 0, borderRadius: 0, padding: 0, rivalCard: 0 }, `${rel}: use FS / radii / spacing / layout and the kit instead of raw values`);
  }
});

test('raw values in unconverted files only ever go down', () => {
  const { total } = measure();
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Counts;
  for (const k of Object.keys(baseline) as (keyof Counts)[]) {
    assert.ok(total[k] <= baseline[k], `${k}: ${total[k]} raw values, baseline allows ${baseline[k]}. A new raw value crept in: use the tokens.`);
    assert.ok(total[k] >= baseline[k], `${k}: ${total[k]} raw values, below the baseline ${baseline[k]}. Good: lower src/lib/oneLookBaseline.json (run this file with --write).`);
  }
});

test('the counter itself sees each kind', () => {
  const sample = "const s = { a: { fontSize: 13 }, b: { borderRadius: 12 }, c: { paddingHorizontal: 10 }, d: { backgroundColor: colors.glass, borderRadius: radii.lg } };\nconst t = { backgroundColor: colors.glass, borderRadius: 18, borderWidth: 1 };";
  assert.deepEqual(countFile(sample), { fontSize: 1, borderRadius: 2, padding: 1, rivalCard: 2 });
});
