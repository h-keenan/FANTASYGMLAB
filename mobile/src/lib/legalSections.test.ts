import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { legalSectionIcon, legalSectionId, splitBulletLeadIn } from './legalSections.ts';

describe('legalSections', () => {
  it('splits a label lead-in', () => {
    assert.deepEqual(splitBulletLeadIn('Account: email.'), { lead: 'Account', sep: ': ', rest: 'email.' });
  });
  it('leaves a plain sentence alone', () => {
    assert.equal(splitBulletLeadIn('Just a sentence.'), null);
  });
  it('maps titles to icons with a fallback', () => {
    assert.equal(legalSectionIcon('Refunds'), 'money');
    assert.equal(legalSectionIcon('Zzz'), 'info');
    assert.equal(legalSectionId("Children's privacy"), 'children-s-privacy');
  });
});
