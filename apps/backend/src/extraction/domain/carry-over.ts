import type { ChangeStatus, ReviewAction } from '@lomi/shared';
import type { ValidatedFieldExtraction } from './evidence.js';

export interface BaselineReviewRecord {
  id: string;
  action: ReviewAction;
  correctedValue: string | null;
  note: string | null;
}

export interface BaselineFieldRecord {
  id: string;
  fieldKey: string;
  value: string | null;
  normalizedQuote: string | null;
  gapReason: string | null;
  latestReview: BaselineReviewRecord | null;
}

export interface CarryOverReviewCopy {
  action: ReviewAction;
  correctedValue: string | null;
  note: string | null;
  sourceReviewId: string;
}

export interface CarryOverFieldDecision {
  field: ValidatedFieldExtraction;
  changeStatus: ChangeStatus;
  previousValueId: string | null;
  carryOverReview: CarryOverReviewCopy | null;
}

function isFieldUnchanged(
  current: ValidatedFieldExtraction,
  previous: BaselineFieldRecord,
): boolean {
  if (current.value === null && previous.value === null) {
    return current.gapReason !== null && current.gapReason === previous.gapReason;
  }

  if (current.value === null || previous.value === null) {
    return false;
  }

  return (
    current.value === previous.value &&
    current.normalizedQuote !== null &&
    previous.normalizedQuote !== null &&
    current.normalizedQuote === previous.normalizedQuote
  );
}

/**
 * Compares newly validated extractions against the latest prior extracted version by field_key.
 * Position or offset shifts elsewhere in the document never break carry-over.
 */
export function computeCarryOverDiff(
  newFields: ValidatedFieldExtraction[],
  previousBaseline: BaselineFieldRecord[] | null,
): CarryOverFieldDecision[] {
  if (!previousBaseline || previousBaseline.length === 0) {
    return newFields.map((field) => ({
      field,
      changeStatus: 'new',
      previousValueId: null,
      carryOverReview: null,
    }));
  }

  const prevByKey = new Map(previousBaseline.map((item) => [item.fieldKey, item]));

  return newFields.map((field) => {
    const prev = prevByKey.get(field.fieldKey);
    if (!prev) {
      return {
        field,
        changeStatus: 'new',
        previousValueId: null,
        carryOverReview: null,
      };
    }

    if (isFieldUnchanged(field, prev)) {
      const carryOverReview: CarryOverReviewCopy | null = prev.latestReview
        ? {
            action: prev.latestReview.action,
            correctedValue: prev.latestReview.correctedValue,
            note: prev.latestReview.note,
            sourceReviewId: prev.latestReview.id,
          }
        : null;

      return {
        field,
        changeStatus: 'unchanged',
        previousValueId: prev.id,
        carryOverReview,
      };
    }

    return {
      field,
      changeStatus: 'changed',
      previousValueId: prev.id,
      carryOverReview: null,
    };
  });
}
