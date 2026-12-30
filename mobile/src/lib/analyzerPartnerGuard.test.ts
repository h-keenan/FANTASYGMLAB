import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: changing the "Trading with" partner clears the verdict on both app and web (a verdict for team A must never sit under team B). */
test('the Analyzer clears its verdict when the partner changes', () => {
  const app = readFileSync(join(import.meta.dirname, '..', 'screens', 'TradeAnalyzerScreen.tsx'), 'utf8');
  assert.match(app, /setVerdict\(null\);\s*\}, \[selectedTeamId\]\)/);
  const web = readFileSync(join(import.meta.dirname, '..', '..', '..', 'web-next', 'src', 'components', 'TradeAnalyzerContent.tsx'), 'utf8');
  assert.match(web, /setSelectedTeamId\(event\.target\.value\);[^}]*setVerdict\(null\)/);
});
