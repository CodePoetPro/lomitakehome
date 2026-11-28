import { z } from 'zod';

export const DocumentTypeSchema = z.enum(['invoice', 'lease', 'market_report']);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const ExtractionJobStatusSchema = z.enum([
  'queued',
  'extracting',
  'extracted',
  'failed',
  'superseded',
]);
export type ExtractionJobStatus = z.infer<typeof ExtractionJobStatusSchema>;

export const FieldValueTypeSchema = z.enum([
  'string',
  'date',
  'money',
  'number',
  'percent',
]);
export type FieldValueType = z.infer<typeof FieldValueTypeSchema>;

export const ChangeStatusSchema = z.enum(['new', 'unchanged', 'changed']);
export type ChangeStatus = z.infer<typeof ChangeStatusSchema>;

export const ReviewActionSchema = z.enum(['approve', 'correct']);
export type ReviewAction = z.infer<typeof ReviewActionSchema>;

export const ExpectedFieldDefinitionSchema = z.object({
  field: z.string().min(1),
  type: FieldValueTypeSchema,
});
export type ExpectedFieldDefinition = z.infer<typeof ExpectedFieldDefinitionSchema>;

export const EXPECTED_FIELDS: Record<DocumentType, readonly ExpectedFieldDefinition[]> = {
  invoice: [
    { field: 'invoice_number', type: 'string' },
    { field: 'issue_date', type: 'date' },
    { field: 'due_date', type: 'date' },
    { field: 'vendor_name', type: 'string' },
    { field: 'total_amount', type: 'money' },
  ],
  lease: [
    { field: 'tenant_name', type: 'string' },
    { field: 'monthly_rent', type: 'money' },
    { field: 'security_deposit', type: 'money' },
    { field: 'lease_start', type: 'date' },
    { field: 'term_months', type: 'number' },
  ],
  market_report: [
    { field: 'report_quarter', type: 'string' },
    { field: 'market_area', type: 'string' },
    { field: 'vacancy_rate', type: 'percent' },
    { field: 'average_rent_1br', type: 'money' },
    { field: 'year_over_year_rent_growth', type: 'percent' },
    { field: 'median_household_income', type: 'money' },
  ],
} as const;

export const CreateDocumentMetadataSchema = z.object({
  type: DocumentTypeSchema,
  title: z.string().trim().min(1).max(255).optional(),
});
export type CreateDocumentMetadata = z.infer<typeof CreateDocumentMetadataSchema>;

export const CreateReviewRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('approve'),
    note: z.string().trim().max(2000).optional(),
  }),
  z.object({
    action: z.literal('correct'),
    correctedValue: z.string().trim().min(1, 'Corrected value is required').max(1000),
    note: z.string().trim().max(2000).optional(),
  }),
]);
export type CreateReviewRequest = z.infer<typeof CreateReviewRequestSchema>;

export const ReviewDtoSchema = z.object({
  id: z.string(),
  extractedValueId: z.string(),
  action: ReviewActionSchema,
  correctedValue: z.string().nullable(),
  note: z.string().nullable(),
  carriedOver: z.boolean(),
  sourceReviewId: z.string().nullable(),
  createdAt: z.string(),
});
export type ReviewDto = z.infer<typeof ReviewDtoSchema>;

export const PreviousValueSummarySchema = z.object({
  id: z.string(),
  versionNumber: z.number().int(),
  value: z.string().nullable(),
  effectiveValue: z.string().nullable(),
  evidenceQuote: z.string().nullable(),
  gapReason: z.string().nullable(),
  latestReview: ReviewDtoSchema.nullable(),
});
export type PreviousValueSummary = z.infer<typeof PreviousValueSummarySchema>;

export const ExtractedValueDtoSchema = z.object({
  id: z.string(),
  versionId: z.string(),
  fieldKey: z.string(),
  fieldType: FieldValueTypeSchema,
  value: z.string().nullable(),
  effectiveValue: z.string().nullable(),
  evidenceQuote: z.string().nullable(),
  normalizedQuote: z.string().nullable(),
  evidenceStartOffset: z.number().int().nullable(),
  evidenceEndOffset: z.number().int().nullable(),
  gapReason: z.string().nullable(),
  rejectedQuote: z.string().nullable(),
  changeStatus: ChangeStatusSchema,
  reviewStatus: z.enum(['pending', 'approved', 'corrected']),
  carriedOver: z.boolean(),
  latestReview: ReviewDtoSchema.nullable(),
  reviewHistory: z.array(ReviewDtoSchema),
  previousValue: PreviousValueSummarySchema.nullable(),
});
export type ExtractedValueDto = z.infer<typeof ExtractedValueDtoSchema>;

export const DocumentProgressDtoSchema = z.object({
  documentId: z.string(),
  versionId: z.string(),
  versionNumber: z.number().int(),
  total: z.number().int(),
  pending: z.number().int(),
  approved: z.number().int(),
  corrected: z.number().int(),
  carriedOver: z.number().int(),
  gaps: z.number().int(),
});
export type DocumentProgressDto = z.infer<typeof DocumentProgressDtoSchema>;

export const ExtractionRunSummarySchema = z.object({
  id: z.string(),
  attemptNumber: z.number().int(),
  modelName: z.string(),
  provider: z.string().nullable(),
  modelId: z.string(),
  status: z.enum(['succeeded', 'failed']),
  errorMessage: z.string().nullable(),
  inputTokens: z.number().int().nullable(),
  outputTokens: z.number().int().nullable(),
  totalTokens: z.number().int().nullable(),
  costUsd: z.number().nullable(),
  durationMs: z.number().int().nullable(),
  createdAt: z.string(),
});
export type ExtractionRunSummary = z.infer<typeof ExtractionRunSummarySchema>;

export const DocumentVersionSummarySchema = z.object({
  id: z.string(),
  versionNumber: z.number().int(),
  originalFilename: z.string(),
  fileSizeBytes: z.number().int(),
  pageCount: z.number().int().nullable(),
  status: ExtractionJobStatusSchema,
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
});
export type DocumentVersionSummary = z.infer<typeof DocumentVersionSummarySchema>;

export const DocumentListItemDtoSchema = z.object({
  id: z.string(),
  type: DocumentTypeSchema,
  title: z.string(),
  currentVersionNumber: z.number().int(),
  currentVersionId: z.string(),
  status: ExtractionJobStatusSchema,
  lastError: z.string().nullable(),
  progress: DocumentProgressDtoSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentListItemDto = z.infer<typeof DocumentListItemDtoSchema>;

export const DocumentDetailDtoSchema = z.object({
  id: z.string(),
  type: DocumentTypeSchema,
  title: z.string(),
  currentVersionNumber: z.number().int(),
  currentVersionId: z.string(),
  status: ExtractionJobStatusSchema,
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
  lastError: z.string().nullable(),
  viewedVersion: DocumentVersionSummarySchema.extend({
    parsedText: z.string().nullable(),
  }),
  versions: z.array(DocumentVersionSummarySchema),
  values: z.array(ExtractedValueDtoSchema),
  progress: DocumentProgressDtoSchema,
  runs: z.array(ExtractionRunSummarySchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentDetailDto = z.infer<typeof DocumentDetailDtoSchema>;
