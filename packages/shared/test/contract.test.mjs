import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CreateReviewRequestSchema,
  EXPECTED_FIELDS,
} from '../dist/index.js';

test('expected fields cover all three fixture document types', () => {
  assert.equal(EXPECTED_FIELDS.invoice.length, 5);
  assert.equal(EXPECTED_FIELDS.lease.length, 5);
  assert.equal(EXPECTED_FIELDS.market_report.length, 6);
});

test('review request schema enforces correctedValue for corrections', () => {
  assert.equal(
    CreateReviewRequestSchema.safeParse({ action: 'approve' }).success,
    true,
  );
  assert.equal(
    CreateReviewRequestSchema.safeParse({ action: 'correct', correctedValue: '  ' }).success,
    false,
  );
  assert.equal(
    CreateReviewRequestSchema.safeParse({
      action: 'correct',
      correctedValue: '$6,126.45',
      note: 'Updated total',
    }).success,
    true,
  );
});
