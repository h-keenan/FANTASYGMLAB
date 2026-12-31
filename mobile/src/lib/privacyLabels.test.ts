import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// The App Privacy answers exist in three places that must tell one story: the manifest every `expo prebuild --clean` ships
// (app.json), the fastlane answers uploaded to App Store Connect, and the table in docs/app-store-privacy-labels.md.
const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8');

interface Entry {
  linked: boolean;
  purposes: string[];
}

// Keys are compared without case: USER_ID -> UserId, UserID in the manifest.
const camel = (id: string) => id.toLowerCase().split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
const norm = (m: Map<string, Entry>) => [...m].map(([k, v]) => [k.toLowerCase(), v] as const).sort();

function fromManifest(): Map<string, Entry> {
  const manifest = JSON.parse(read('../../app.json')).expo.ios.privacyManifests;
  assert.equal(manifest.NSPrivacyTracking, false);
  const out = new Map<string, Entry>();
  for (const t of manifest.NSPrivacyCollectedDataTypes) {
    assert.equal(t.NSPrivacyCollectedDataTypeTracking, false);
    out.set(t.NSPrivacyCollectedDataType.replace('NSPrivacyCollectedDataType', ''), {
      linked: t.NSPrivacyCollectedDataTypeLinked,
      purposes: (t.NSPrivacyCollectedDataTypePurposes as string[]).map((p) => p.replace('NSPrivacyCollectedDataTypePurpose', '')).sort(),
    });
  }
  return out;
}

function fromFastlane(): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const t of JSON.parse(read('../../fastlane/app_privacy_details.json'))) {
    out.set(camel(t.category), {
      linked: t.data_protections.includes('DATA_LINKED_TO_YOU'),
      purposes: (t.purposes as string[]).map(camel).sort(),
    });
  }
  return out;
}

function fromDoc(): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const line of read('../../../docs/app-store-privacy-labels.md').split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 6 || !/^`[A-Z_]+`$/.test(cells[1])) continue;
    const key = cells[2].replace(/`/g, '');
    out.set(key, {
      linked: cells[3] === 'yes',
      purposes: cells[4].split(',').map((p) => camel(p.replace(/`/g, '').trim())).sort(),
    });
    assert.equal(camel(cells[1].replace(/`/g, '')).toLowerCase(), key.toLowerCase(), `doc row ${cells[1]} names a different manifest type`);
  }
  return out;
}

test('app.json manifest, fastlane answers and the doc table agree', () => {
  const manifest = fromManifest();
  assert.ok(manifest.size >= 8);
  assert.deepEqual(norm(fromFastlane()), norm(manifest));
  assert.deepEqual(norm(fromDoc()), norm(manifest));
});

test('Name is not declared anywhere (the app asks Apple for the email only)', () => {
  assert.ok(!fromManifest().has('Name'));
  assert.ok(!fromFastlane().has('Name'));
});

test('the manifest keeps the required-reason APIs the template already shipped', () => {
  const apis = JSON.parse(read('../../app.json')).expo.ios.privacyManifests.NSPrivacyAccessedAPITypes;
  const byType = Object.fromEntries(apis.map((a: { NSPrivacyAccessedAPIType: string; NSPrivacyAccessedAPITypeReasons: string[] }) => [a.NSPrivacyAccessedAPIType.replace('NSPrivacyAccessedAPICategory', ''), a.NSPrivacyAccessedAPITypeReasons]));
  assert.deepEqual(byType, {
    FileTimestamp: ['C617.1', '0A2A.1', '3B52.1'],
    UserDefaults: ['CA92.1'],
    SystemBootTime: ['35F9.1'],
    DiskSpace: ['E174.1', '85F4.1'],
  });
});
