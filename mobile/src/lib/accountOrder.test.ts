import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: the app's Account page has the website's sections in the website's order (web-next AccountContent.tsx), every row kept. */
const source = readFileSync(join(import.meta.dirname, '../screens/MoreScreen.tsx'), 'utf8');

test('sections follow the website: Account, league settings, Saved leagues, Referral, Preferences, Notifications, Privacy & data, Help & legal, Sign out', () => {
  const at = (needle: string) => {
    const i = source.indexOf(needle);
    assert.ok(i >= 0, `${needle} missing`);
    return i;
  };
  const order = [
    '<SectionHeading title="Account" topGap={16} />',
    '<LeagueSettingsSection leagueId',
    '<SectionHeading title="Saved leagues" topGap={16} />',
    '<ReferralCard />',
    '<SectionHeading title="Preferences" topGap={16} />',
    '<SectionHeading title="Notifications" topGap={16} />',
    '<SectionHeading title="Privacy & data" topGap={16} />',
    '<SectionHeading title="Help & legal" topGap={16} />',
    'testID="more-signout"',
  ].map(at);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('Delete account is a row of Privacy & data (like the website), not a separate card at the bottom', () => {
  const privacy = source.indexOf('<SectionHeading title="Privacy & data" topGap={16} />');
  const help = source.indexOf('<SectionHeading title="Help & legal" topGap={16} />');
  const del = source.indexOf('testID="more-delete-account"');
  assert.ok(privacy < del && del < help);
  assert.doesNotMatch(source, /testID="more-session"/);
});

test('every row the page had is still there', () => {
  for (const label of ['Sleeper username', 'label="Plan"', 'GM Plan', 'Trade History', 'Guess the Player Leaderboard', 'EXPORT_DATA_LABEL', 'Privacy mode', 'Replay the tour', 'Help &amp; feedback|Help & feedback', 'Legal']) {
    assert.match(source, new RegExp(label), `${label} row`);
  }
});
