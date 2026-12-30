// Run with: node --experimental-strip-types --test src/lib/playerDetailTabs.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const page = readFileSync(join(import.meta.dirname, '../screens/PlayerDetailScreen.tsx'), 'utf8');

describe('player page tabs', () => {
  it('sit directly under the player: the hero is the only thing pushed before them', () => {
    const start = page.indexOf('const content: React.ReactNode[] = [];');
    const before = page.slice(start, page.indexOf('const tabBarIndex = content.length;'));
    assert.equal(before.match(/content\.push\(/g)?.length, 1);
    assert.match(before, /<PlayerHero/);
  });
  it('organize every section: nothing but the snapshot, loading, error and credit lines is pushed outside a tab', () => {
    const body = page.slice(page.indexOf('const tabBarIndex = content.length;'), page.indexOf('<ScrollView\n      ref={pageRef}'));
    for (const section of ['<PlayerNewsSection', '<CareerSection', '<ScheduleSection', '<PlayerTrendsPanel', '<AwardsStrip', '<BioSection', '<PlayerSectionRows', '<ModelSection']) {
      assert.equal(body.split(section).length - 1, 1, `${section} appears once`);
      const guards = [...body.slice(0, body.indexOf(section)).matchAll(/activeTab === '(\w+)'/g)];
      assert.ok(guards.length > 0, `${section} is inside a tab`);
    }
  });
  it('are not a box: no page-colored fill behind the strip', () => {
    const wrap = /tabBarWrap: \{[^}]*\}/.exec(page)?.[0] ?? '';
    assert.ok(wrap && !wrap.includes('backgroundColor'));
  });
});
