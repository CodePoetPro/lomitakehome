import type {
  DocumentDetailDto,
  DocumentListItemDto,
  DocumentProgressDto,
  DocumentVersionSummary,
  ExtractedValueDto,
  ExtractionRunSummary,
  PreviousValueSummary,
  ReviewDto,
} from '@lomi/shared';
import { EXPECTED_FIELDS } from '@lomi/shared';
import type {
  DocumentEntity,
  DocumentVersionEntity,
  ExtractedValueEntity,
  ExtractionJobEntity,
  ExtractionRunEntity,
  ReviewEntity,
} from '../database/entities/index.js';

export function toReviewDto(review: ReviewEntity): ReviewDto {
  return {
    id: review.id,
    extractedValueId: review.extractedValueId,
    action: review.action,
    correctedValue: review.correctedValue,
    note: review.note,
    carriedOver: review.carriedOver,
    sourceReviewId: review.sourceReviewId,
    createdAt: review.createdAt.toISOString(),
  };
}

export function sortReviewsDesc(reviews: ReviewEntity[]): ReviewEntity[] {
  return [...reviews].sort((a, b) => {
    const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

export function deriveEffectiveValue(
  rawValue: string | null,
  latestReview: ReviewEntity | null,
): string | null {
  if (latestReview?.action === 'correct') {
    return latestReview.correctedValue;
  }
  return rawValue;
}

export function deriveReviewStatus(
  latestReview: ReviewEntity | null,
): 'pending' | 'approved' | 'corrected' {
  if (!latestReview) {
    return 'pending';
  }
  return latestReview.action === 'correct' ? 'corrected' : 'approved';
}

export function computeProgress(
  documentId: string,
  versionId: string,
  versionNumber: number,
  values: ExtractedValueDto[],
): DocumentProgressDto {
  let pending = 0;
  let approved = 0;
  let corrected = 0;
  let carriedOver = 0;
  let gaps = 0;

  for (const item of values) {
    if (item.value === null) {
      gaps += 1;
    }
    if (item.reviewStatus === 'pending') {
      pending += 1;
    } else if (item.reviewStatus === 'approved') {
      approved += 1;
    } else {
      corrected += 1;
    }
    if (item.carriedOver) {
      carriedOver += 1;
    }
  }

  return {
    documentId,
    versionId,
    versionNumber,
    total: values.length,
    pending,
    approved,
    corrected,
    carriedOver,
    gaps,
  };
}

export function toVersionSummary(
  version: DocumentVersionEntity,
  job: ExtractionJobEntity,
): DocumentVersionSummary {
  return {
    id: version.id,
    versionNumber: version.versionNumber,
    originalFilename: version.originalFilename,
    fileSizeBytes: version.fileSizeBytes,
    pageCount: version.pageCount,
    status: job.status,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    lastError: job.lastError,
    createdAt: version.createdAt.toISOString(),
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
  };
}

export function toRunSummary(run: ExtractionRunEntity): ExtractionRunSummary {
  return {
    id: run.id,
    attemptNumber: run.attemptNumber,
    modelName: run.modelName,
    provider: run.provider,
    modelId: run.modelId,
    status: run.status,
    errorMessage: run.errorMessage,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    totalTokens: run.totalTokens,
    costUsd: run.costUsd !== null ? Number(run.costUsd) : null,
    durationMs: run.durationMs,
    createdAt: run.createdAt.toISOString(),
  };
}

export function toExtractedValueDto(
  entity: ExtractedValueEntity,
  reviewsByValueId: Map<string, ReviewEntity[]>,
  previousValuesById: Map<string, { value: ExtractedValueEntity; versionNumber: number }>,
): ExtractedValueDto {
  const sortedReviews = sortReviewsDesc(reviewsByValueId.get(entity.id) ?? []);
  const latestReview = sortedReviews[0] ?? null;

  let previousValue: PreviousValueSummary | null = null;
  if (entity.previousValueId) {
    const prev = previousValuesById.get(entity.previousValueId);
    if (prev) {
      const prevReviews = sortReviewsDesc(reviewsByValueId.get(prev.value.id) ?? []);
      const prevLatest = prevReviews[0] ?? null;
      previousValue = {
        id: prev.value.id,
        versionNumber: prev.versionNumber,
        value: prev.value.value,
        effectiveValue: deriveEffectiveValue(prev.value.value, prevLatest),
        evidenceQuote: prev.value.evidenceQuote,
        gapReason: prev.value.gapReason,
        latestReview: prevLatest ? toReviewDto(prevLatest) : null,
      };
    }
  }

  return {
    id: entity.id,
    versionId: entity.versionId,
    fieldKey: entity.fieldKey,
    fieldType: entity.fieldType,
    value: entity.value,
    effectiveValue: deriveEffectiveValue(entity.value, latestReview),
    evidenceQuote: entity.evidenceQuote,
    normalizedQuote: entity.normalizedQuote,
    evidenceStartOffset: entity.evidenceStartOffset,
    evidenceEndOffset: entity.evidenceEndOffset,
    gapReason: entity.gapReason,
    rejectedQuote: entity.rejectedQuote,
    changeStatus: entity.changeStatus,
    reviewStatus: deriveReviewStatus(latestReview),
    carriedOver: latestReview?.carriedOver ?? false,
    latestReview: latestReview ? toReviewDto(latestReview) : null,
    reviewHistory: sortedReviews.map(toReviewDto),
    previousValue,
  };
}

export function sortValuesForReview(
  documentType: DocumentEntity['type'],
  values: ExtractedValueDto[],
): ExtractedValueDto[] {
  const fieldOrder = new Map<string, number>(
    EXPECTED_FIELDS[documentType].map((f, idx) => [f.field, idx]),
  );

  const priority = (item: ExtractedValueDto): number => {
    if (item.reviewStatus === 'pending') {
      if (item.changeStatus === 'changed') return 0;
      if (item.value === null) return 1;
      return 2;
    }
    if (item.reviewStatus === 'corrected') return 3;
    return 4;
  };

  return [...values].sort((a, b) => {
    const pDiff = priority(a) - priority(b);
    if (pDiff !== 0) return pDiff;
    return (fieldOrder.get(a.fieldKey) ?? 999) - (fieldOrder.get(b.fieldKey) ?? 999);
  });
}

export function toDocumentListItem(params: {
  doc: DocumentEntity;
  currentVersion: DocumentVersionEntity;
  currentJob: ExtractionJobEntity;
  values: ExtractedValueDto[];
}): DocumentListItemDto {
  const { doc, currentVersion, currentJob, values } = params;
  return {
    id: doc.id,
    type: doc.type,
    title: doc.title,
    currentVersionNumber: currentVersion.versionNumber,
    currentVersionId: currentVersion.id,
    status: currentJob.status,
    lastError: currentJob.lastError,
    progress: computeProgress(doc.id, currentVersion.id, currentVersion.versionNumber, values),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toDocumentDetail(params: {
  doc: DocumentEntity;
  currentVersion: DocumentVersionEntity;
  currentJob: ExtractionJobEntity;
  viewedVersion: DocumentVersionEntity;
  viewedJob: ExtractionJobEntity;
  versions: Array<{ version: DocumentVersionEntity; job: ExtractionJobEntity }>;
  values: ExtractedValueDto[];
  runs: ExtractionRunEntity[];
}): DocumentDetailDto {
  const { doc, currentVersion, currentJob, viewedVersion, viewedJob, versions, values, runs } =
    params;

  const sortedValues = sortValuesForReview(doc.type, values);

  return {
    id: doc.id,
    type: doc.type,
    title: doc.title,
    currentVersionNumber: currentVersion.versionNumber,
    currentVersionId: currentVersion.id,
    status: currentJob.status,
    attempts: currentJob.attempts,
    maxAttempts: currentJob.maxAttempts,
    lastError: currentJob.lastError,
    viewedVersion: {
      ...toVersionSummary(viewedVersion, viewedJob),
      parsedText: viewedVersion.parsedText,
    },
    versions: versions
      .map(({ version, job }) => toVersionSummary(version, job))
      .sort((a, b) => b.versionNumber - a.versionNumber),
    values: sortedValues,
    progress: computeProgress(
      doc.id,
      viewedVersion.id,
      viewedVersion.versionNumber,
      sortedValues,
    ),
    runs: runs.map(toRunSummary),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
