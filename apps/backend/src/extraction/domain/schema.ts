import { z } from 'zod';
import {
  EXPECTED_FIELDS,
  type DocumentType,
  type ExpectedFieldDefinition,
} from '@lomi/shared';

export type LlmFieldResult =
  | { value: string; evidence_quote: string }
  | { value: null; gap_reason: string };

export type LlmExtractionResult = Record<string, LlmFieldResult>;

const RawFieldWireSchema = z
  .strictObject({
    value: z
      .string()
      .nullable()
      .describe('Extracted field value formatted concisely, or null if not found in the document'),
    evidence_quote: z
      .string()
      .nullable()
      .describe(
        'Exact verbatim substring copied from the document text proving the value, or null if value is null',
      ),
    gap_reason: z
      .string()
      .nullable()
      .describe(
        'Short explanation of why the field could not be extracted when value is null, otherwise null',
      ),
  })
  .transform((raw): LlmFieldResult => {
    const cleanedValue = raw.value?.trim() ?? '';
    const cleanedQuote = raw.evidence_quote?.trim() ?? '';
    const cleanedGap = raw.gap_reason?.trim() ?? '';

    if (cleanedValue.length > 0 && cleanedQuote.length > 0) {
      return {
        value: cleanedValue,
        evidence_quote: cleanedQuote,
      };
    }

    if (cleanedValue.length > 0 && cleanedQuote.length === 0) {
      return {
        value: null,
        gap_reason: 'evidence_not_found',
      };
    }

    return {
      value: null,
      gap_reason: cleanedGap.length > 0 ? cleanedGap : 'not_found',
    };
  });

function describeField(def: ExpectedFieldDefinition): string {
  switch (def.type) {
    case 'date':
      return `Field "${def.field}" (type: date, format YYYY-MM-DD).`;
    case 'money':
      return `Field "${def.field}" (type: money, include currency symbol e.g. $5,230.29).`;
    case 'percent':
      return `Field "${def.field}" (type: percent, include % e.g. 4.2%).`;
    case 'number':
      return `Field "${def.field}" (type: number, digits only e.g. 24).`;
    default:
      return `Field "${def.field}" (type: string).`;
  }
}

/**
 * Builds a Zod schema for AiService.generateObject().
 * The wire input shape uses flat nullable properties per field so strict JSON Schema mode
 * works uniformly across all OpenRouter upstream providers; the Zod transform yields the
 * strict discriminated union { value, evidence_quote } | { value: null, gap_reason }.
 */
export function buildExtractionSchema(documentType: DocumentType) {
  const fields = EXPECTED_FIELDS[documentType];
  const shape: Record<string, typeof RawFieldWireSchema> = {};
  for (const fieldDef of fields) {
    shape[fieldDef.field] = RawFieldWireSchema.describe(describeField(fieldDef));
  }
  return z.strictObject(shape);
}
