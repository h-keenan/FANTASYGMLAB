import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: the ESPN / Fleaflicker / MFL / Yahoo import steps use the shared Button and one error colour (the danger lane). */
const ROOT = join(import.meta.dirname, '..');
const FILES = ['components/EspnLeagueImport.tsx', 'components/EspnLoginPanel.tsx', 'components/YahooConnectStep.tsx'];

test('no home-made primary, cancel or retry button in the import steps', () => {
  for (const file of FILES) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    assert.doesNotMatch(source, /primaryButton|cancelButton|retryText|linkText/, file);
    assert.match(source, /import Button from '\.\/Button'/, file);
  }
});

test('errors are one colour, never the warning amber', () => {
  for (const file of FILES) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    const error = /error: \{[^}]*color: colors\.(\w+)/.exec(source);
    if (error) assert.equal(error[1], 'danger', file);
  }
});

test('"How to find" is a heading under the info button, not a link-coloured line', () => {
  const source = readFileSync(join(ROOT, 'components/EspnLoginPanel.tsx'), 'utf8');
  assert.doesNotMatch(source, /styles\.link\b/);
  assert.match(source, /InfoToggle/);
});

test('no Cancel, Next or second Back inside the import steps: the sheet has the X, the header has the one Back', () => {
  const source = readFileSync(join(ROOT, 'components/EspnLeagueImport.tsx'), 'utf8');
  assert.doesNotMatch(source, /label="(Cancel|Next|Back|Change league ID|Use a different league)"/);
  assert.match(source, /onStepBackChange/);
});
