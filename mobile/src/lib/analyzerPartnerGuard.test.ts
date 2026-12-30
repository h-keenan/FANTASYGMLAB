import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: changing the "Trading with" partner clears the verdict on both app and web (a verdict for team A must never sit under team B). */
test('the Analyzer clears its verdict when the partner changes', () => {
  const app = readFileSync(join(import.meta.dirname, '..', 'screens', 'TradeAnalyzerScreen.tsx'), 'utf8');
  assert.match(app, /clearVerdict\(\);\s*\}, \[selectedTeamId, clearVerdict\]\)/);
  const web = readFileSync(join(import.meta.dirname, '..', '..', '..', 'web-next', 'src', 'components', 'TradeAnalyzerContent.tsx'), 'utf8');
  assert.match(web, /setSelectedTeamId\(event\.target\.value\);[^}]*clearVerdict\(\)/);
});

/** Guard: the Analyzer retires a verdict in ONE place, together with its role notes, planning note, assumptions and overflow note. */
test('the Analyzer never clears a verdict on its own', () => {
  const app = readFileSync(join(import.meta.dirname, '..', 'screens', 'TradeAnalyzerScreen.tsx'), 'utf8');
  assert.equal((app.match(/setVerdict\(null\)/g) ?? []).length, 1, 'only clearVerdict itself may call setVerdict(null)');
  const web = readFileSync(join(import.meta.dirname, '..', '..', '..', 'web-next', 'src', 'components', 'TradeAnalyzerContent.tsx'), 'utf8');
  assert.equal((web.match(/setVerdict\(null\)/g) ?? []).length, 1, 'web: only clearVerdict itself may call setVerdict(null)');
  const webBody = web.slice(web.indexOf('function clearVerdict()'), web.indexOf('}', web.indexOf('function clearVerdict()')));
  for (const setter of ['setVerdict(null)', 'setPlanningNote("")', 'setRoleNotes([])', 'setRoleNotesLocked(false)', 'setAssumptions(null)', 'setRosterOverflow(null)']) {
    assert.ok(webBody.includes(setter), `web clearVerdict must reset ${setter}`);
  }
  const body = app.slice(app.indexOf('const clearVerdict = useCallback'), app.indexOf('}, []);', app.indexOf('const clearVerdict = useCallback')));
  for (const setter of ['setVerdict(null)', "setPlanningNote('')", 'setRoleNotes([])', 'setRoleNotesLocked(false)', 'setAssumptions(null)', 'setRosterOverflow(null)']) {
    assert.ok(body.includes(setter), `clearVerdict must reset ${setter}`);
  }
});
