import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { GUIDE_APP_ROUTE, GUIDE_EVENTS, GUIDE_STEPS, allGuideSourceUrls, allGuideStrings } from './firstLeagueGuide.ts';

test('five steps in order, each instruction step cites a help page', () => {
  assert.deepEqual(GUIDE_STEPS.map((s) => s.key), ['place', 'redraft', 'create', 'people', 'connect']);
  for (const s of GUIDE_STEPS.slice(0, 4)) {
    const urls = [...s.links, ...(s.platforms ?? []).flatMap((p) => p.links)];
    assert.ok(urls.length > 0, s.key);
  }
  assert.ok(allGuideSourceUrls().every((u) => u.startsWith('https://')));
});

test('none of the removed claims come back', () => {
  const text = allGuideStrings().join('\n');
  assert.doesNotMatch(text, /15 minutes|half-PPR|\b12\b|Moving a Dynasty League|no money|coming soon/i);
  for (const s of allGuideStrings()) assert.ok(!s.includes('—'));
});

test('event names match the analytics allowlist and the route name is stable', () => {
  assert.deepEqual(Object.values(GUIDE_EVENTS), ['guide_viewed', 'guide_step_opened', 'guide_connect_clicked', 'guide_practice_clicked']);
  assert.equal(GUIDE_APP_ROUTE, 'FirstLeagueGuide');
});

test('mobile copy is byte-identical with the web copy', () => {
  const here = readFileSync(path.join(process.cwd(), 'src/lib/firstLeagueGuide.ts'), 'utf8');
  const web = readFileSync(path.join(process.cwd(), '../web-next/src/lib/firstLeagueGuide.ts'), 'utf8');
  assert.equal(here, web);
});
