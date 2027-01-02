import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';

// Settled pages guard (rules: scripts/check_settled_pages.mjs, which scans web-next/ and mobile/).
describe('settled pages scan', () => {
  it('keeps every settled page on the shared gate', () => {
    const script = path.resolve(import.meta.dirname, '../../../scripts/check_settled_pages.mjs');
    let output = '';
    try {
      output = execFileSync('node', [script], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      const failure = error as { stderr?: string; stdout?: string };
      throw new Error(failure.stderr || failure.stdout || String(error));
    }
    assert.ok(output.includes('passed'));
  });
});
