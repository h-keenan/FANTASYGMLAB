import test from 'node:test';
import assert from 'node:assert/strict';
import { projectedRatingLabel, projectedRatingNote } from './collegeScoutingPresentation.ts';

const rating = {
  value: 72,
  projected: true as const,
  label: 'Projected',
  basis: 'college_production' as const,
  confidence: 'medium' as const,
  components: { production: 70 },
  formula_version: 1,
};

test('projected rating label always says Projected and hides when absent', () => {
  assert.equal(projectedRatingLabel(rating), 'Projected 72');
  assert.equal(projectedRatingLabel(null), null);
});

test('projected rating note says it is not a verified grade', () => {
  assert.match(projectedRatingNote(rating), /Not a verified grade/);
});
