import { DocumentEntity } from './document.entity.js';
import { DocumentFileEntity } from './document-file.entity.js';
import { DocumentVersionEntity } from './document-version.entity.js';
import { ExtractedValueEntity } from './extracted-value.entity.js';
import { ExtractionJobEntity } from './extraction-job.entity.js';
import { ExtractionRunEntity } from './extraction-run.entity.js';
import { ReviewEntity } from './review.entity.js';

export const DATABASE_ENTITIES = [
  DocumentEntity,
  DocumentVersionEntity,
  DocumentFileEntity,
  ExtractionJobEntity,
  ExtractionRunEntity,
  ExtractedValueEntity,
  ReviewEntity,
];

export {
  DocumentEntity,
  DocumentVersionEntity,
  DocumentFileEntity,
  ExtractionJobEntity,
  ExtractionRunEntity,
  ExtractedValueEntity,
  ReviewEntity,
};
