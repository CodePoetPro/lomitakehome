import {
  EXPECTED_FIELDS,
  type DocumentType,
  type ExpectedFieldDefinition,
  type FieldValueType,
} from '@lomi/shared';
import {
  normalizeForMatching,
  normalizeWithOffsetMap,
  type IndexedNormalizedText,
} from './normalize.js';
import type { LlmExtractionResult, LlmFieldResult } from './schema.js';

export interface ValidatedFieldExtraction {
  fieldKey: string;
  fieldType: FieldValueType;
  value: string | null;
  evidenceQuote: string | null;
  normalizedQuote: string | null;
  evidenceStartOffset: number | null;
  evidenceEndOffset: number | null;
  gapReason: string | null;
  rejectedQuote: string | null;
}

export function validateFieldEvidence(
  fieldDef: ExpectedFieldDefinition,
  llmField: LlmFieldResult | undefined,
  indexedText: IndexedNormalizedText,
): ValidatedFieldExtraction {
  if (!llmField) {
    return {
      fieldKey: fieldDef.field,
      fieldType: fieldDef.type,
      value: null,
      evidenceQuote: null,
      normalizedQuote: null,
      evidenceStartOffset: null,
      evidenceEndOffset: null,
      gapReason: 'missing_from_llm_response',
      rejectedQuote: null,
    };
  }

  if (llmField.value === null) {
    return {
      fieldKey: fieldDef.field,
      fieldType: fieldDef.type,
      value: null,
      evidenceQuote: null,
      normalizedQuote: null,
      evidenceStartOffset: null,
      evidenceEndOffset: null,
      gapReason: llmField.gap_reason.trim() || 'not_found',
      rejectedQuote: null,
    };
  }

  const rawQuote = llmField.evidence_quote.trim();
  const normalizedQuote = normalizeForMatching(rawQuote);
  if (normalizedQuote.length === 0) {
    return {
      fieldKey: fieldDef.field,
      fieldType: fieldDef.type,
      value: null,
      evidenceQuote: null,
      normalizedQuote: null,
      evidenceStartOffset: null,
      evidenceEndOffset: null,
      gapReason: 'evidence_not_found',
      rejectedQuote: rawQuote || null,
    };
  }

  const matchIndex = indexedText.normalizedText.indexOf(normalizedQuote);
  if (matchIndex === -1) {
    // Hallucination defense: discard value completely and record the rejected quote for debugging.
    return {
      fieldKey: fieldDef.field,
      fieldType: fieldDef.type,
      value: null,
      evidenceQuote: null,
      normalizedQuote: null,
      evidenceStartOffset: null,
      evidenceEndOffset: null,
      gapReason: 'evidence_not_found',
      rejectedQuote: rawQuote,
    };
  }

  const startOffset = indexedText.offsetMap[matchIndex];
  const lastNormIdx = matchIndex + normalizedQuote.length - 1;
  const endOffset = indexedText.offsetMap[lastNormIdx] + 1;

  return {
    fieldKey: fieldDef.field,
    fieldType: fieldDef.type,
    value: llmField.value.trim(),
    evidenceQuote: rawQuote,
    normalizedQuote,
    evidenceStartOffset: startOffset,
    evidenceEndOffset: endOffset,
    gapReason: null,
    rejectedQuote: null,
  };
}

export function validateAllEvidence(
  documentType: DocumentType,
  parsedText: string,
  llmOutput: LlmExtractionResult,
): { normalizedText: string; fields: ValidatedFieldExtraction[] } {
  const indexed = normalizeWithOffsetMap(parsedText);
  const expected = EXPECTED_FIELDS[documentType];
  const fields = expected.map((def) => validateFieldEvidence(def, llmOutput[def.field], indexed));
  return {
    normalizedText: indexed.normalizedText,
    fields,
  };
}
