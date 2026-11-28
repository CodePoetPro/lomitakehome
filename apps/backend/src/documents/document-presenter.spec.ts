import type { ExtractedValueDto } from '@lomi/shared';
import {
  computeProgress,
  deriveEffectiveValue,
  sortValuesForReview,
} from './document-presenter.js';
import type { ReviewEntity } from '../database/entities/review.entity.js';

function makeValue(overrides: Partial<ExtractedValueDto>): ExtractedValueDto {
  return {
    id: 'val-1',
    versionId: 'ver-1',
    fieldKey: 'invoice_number',
    fieldType: 'string',
    value: 'INV-1',
    effectiveValue: 'INV-1',
    evidenceQuote: 'Invoice Number: INV-1',
    normalizedQuote: 'Invoice Number: INV-1',
    evidenceStartOffset: 0,
    evidenceEndOffset: 21,
    gapReason: null,
    rejectedQuote: null,
    changeStatus: 'new',
    reviewStatus: 'pending',
    carriedOver: false,
    latestReview: null,
    reviewHistory: [],
    previousValue: null,
    ...overrides,
  };
}

describe('document-presenter', () => {
  it('derives effective value from latest correction without overwriting raw extraction', () => {
    const correction = {
      id: 'rev-1',
      action: 'correct',
      correctedValue: '$6,126.45',
      note: 'Adjusted tax',
    } as ReviewEntity;

    expect(deriveEffectiveValue('$5,230.29', correction)).toBe('$6,126.45');
    expect(deriveEffectiveValue('$5,230.29', null)).toBe('$5,230.29');
  });

  it('computes progress counts where pending + approved + corrected = total and carriedOver overlaps', () => {
    const values: ExtractedValueDto[] = [
      makeValue({ fieldKey: 'invoice_number', reviewStatus: 'approved', carriedOver: true }),
      makeValue({ fieldKey: 'issue_date', reviewStatus: 'approved', carriedOver: true }),
      makeValue({ fieldKey: 'vendor_name', reviewStatus: 'corrected', carriedOver: true }),
      makeValue({ fieldKey: 'due_date', reviewStatus: 'pending', changeStatus: 'changed' }),
      makeValue({
        fieldKey: 'total_amount',
        value: null,
        effectiveValue: null,
        gapReason: 'evidence_not_found',
        reviewStatus: 'pending',
        changeStatus: 'changed',
      }),
    ];

    const progress = computeProgress('doc-1', 'ver-2', 2, values);
    expect(progress).toEqual({
      documentId: 'doc-1',
      versionId: 'ver-2',
      versionNumber: 2,
      total: 5,
      pending: 2,
      approved: 2,
      corrected: 1,
      carriedOver: 3,
      gaps: 1,
    });
    expect(progress.pending + progress.approved + progress.corrected).toBe(progress.total);
  });

  it('sorts pending changed items first, then pending gaps, then other pending, then reviewed', () => {
    const values: ExtractedValueDto[] = [
      makeValue({ fieldKey: 'invoice_number', reviewStatus: 'approved', carriedOver: true }),
      makeValue({ fieldKey: 'vendor_name', reviewStatus: 'corrected' }),
      makeValue({ fieldKey: 'issue_date', reviewStatus: 'pending', changeStatus: 'new' }),
      makeValue({ fieldKey: 'total_amount', reviewStatus: 'pending', changeStatus: 'changed' }),
      makeValue({
        fieldKey: 'due_date',
        value: null,
        gapReason: 'not_found',
        reviewStatus: 'pending',
        changeStatus: 'new',
      }),
    ];

    const sorted = sortValuesForReview('invoice', values);
    expect(sorted.map((v) => v.fieldKey)).toEqual([
      'total_amount',
      'due_date',
      'issue_date',
      'vendor_name',
      'invoice_number',
    ]);
  });
});
