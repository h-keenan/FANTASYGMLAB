import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  GUIDE_CONTENT,
  GUIDE_COPY,
  GUIDE_FEATURE,
  GUIDE_PLATFORMS,
  GUIDE_PLATFORM_CLICKED_ACTION,
  GUIDE_VIEWED_ACTION,
  GUIDE_APP_ROUTE,
  INVITE_MESSAGE,
  RECOMMENDED_SETTINGS,
  allGuideSourceUrls,
} from './firstLeagueGuide.ts';

test('every platform has cited https steps on its own help domain', () => {
  const hosts: Record<string, string> = { sleeper: 'support.sleeper.com', espn: 'www.espn.com', yahoo: 'help.yahoo.com' };
  for (const p of GUIDE_PLATFORMS) {
    assert.ok(GUIDE_CONTENT[p].steps.length > 0);
    for (const s of GUIDE_CONTENT[p].steps) {
      const u = new URL(s.source.url);
      assert.equal(u.protocol, 'https:');
      assert.equal(u.host, hosts[p]);
    }
  }
  assert.ok(allGuideSourceUrls().every((u) => u.startsWith('https://')));
});

test('analytics ids match the allowlisted event', () => {
  assert.equal(GUIDE_FEATURE, 'first_league_guide');
  assert.equal(GUIDE_VIEWED_ACTION, 'viewed');
  assert.equal(GUIDE_PLATFORM_CLICKED_ACTION, 'platform_clicked');
  assert.equal(GUIDE_APP_ROUTE, 'FirstLeagueGuide');
});

test('settings are labelled a suggestion, invite is short, no em-dashes', () => {
  assert.match(GUIDE_COPY.settingsNote, /suggestion/i);
  assert.ok(RECOMMENDED_SETTINGS.length >= 3);
  const scoring = RECOMMENDED_SETTINGS.find((s) => s.label === 'Scoring');
  assert.equal(scoring?.value, 'Standard');
  assert.ok(!/ppr/i.test(scoring?.why ?? ''));
  assert.ok(INVITE_MESSAGE.length < 300);
  const all = JSON.stringify([GUIDE_COPY, GUIDE_CONTENT, RECOMMENDED_SETTINGS, INVITE_MESSAGE]);
  assert.ok(!all.includes('—'));
});

test('mobile copy is byte-identical to the web twin', () => {
  const here = readFileSync(path.join(process.cwd(), 'src/lib/firstLeagueGuide.ts'), 'utf8');
  const web = readFileSync(path.join(process.cwd(), '../web-next/src/lib/firstLeagueGuide.ts'), 'utf8');
  assert.equal(here, web);
});
