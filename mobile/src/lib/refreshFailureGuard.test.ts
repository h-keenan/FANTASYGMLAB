import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/**
 * Guard for lib/loadState.ts: a Sim component that READS AGAIN (on the game tick or a refreshKey) must not turn a failed re-read
 * into the full error screen while its data is on screen. A re-reading component that sets an error/failed flag from a catch must
 * use the one rule (RefreshFailedStrip, useRefreshableLoad or lib/loadState) or show the error only when nothing is loaded.
 */
const SETS_ERROR = /\.catch\(\s*\([^)]*\)\s*=>\s*\{?\s*(?:if \([^)]*\)\s*)?(?:setState\(\s*['"]error['"]\s*\)|setFailed\(true\))/;
const REREADS = /\[[^\]]*(?:ctx\.tick|\btick\b|refreshKey)[^\]]*\]/;
const USES_RULE = /RefreshFailedStrip|useRefreshableLoad|lib\/loadState/;

function simFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => /^Sim.*\.tsx$/.test(name) && !/\.test\./.test(name))
    .map((name) => join(dir, name));
}

for (const [label, dir] of [
  ['app', join(import.meta.dirname, '..', 'components')],
  ['web', join(import.meta.dirname, '..', '..', '..', 'web-next', 'src', 'components')],
] as const) {
  test(`${label}: Sim components that re-read keep their data on a failed refresh`, () => {
    const offenders = simFiles(dir)
      .filter((file) => {
        const source = readFileSync(file, 'utf8');
        return SETS_ERROR.test(source.replace(/\n\s*/g, ' ')) && REREADS.test(source) && !USES_RULE.test(source);
      })
      .map((file) => file.slice(dir.length + 1));
    assert.deepEqual(offenders, [], `Use RefreshFailedStrip / lib/loadState (a failed refresh keeps the data on screen): ${offenders.join(', ')}`);
  });
}
