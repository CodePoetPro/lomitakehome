import { EXPECTED_FIELDS, type DocumentType } from '@lomi/shared';

export interface ExtractionPrompt {
  instructions: string;
  prompt: string;
}

export function buildExtractionPrompt(
  documentType: DocumentType,
  parsedText: string,
): ExtractionPrompt {
  const fields = EXPECTED_FIELDS[documentType];
  const fieldList = fields
    .map((f) => `- ${f.field} (${f.type})`)
    .join('\n');

  const instructions = [
    'You extract structured fields from business documents with strict verbatim provenance.',
    'Rules:',
    '1. Extract ONLY from the provided document text. Never guess, infer, or compute unstated values.',
    '2. For every field that is present, provide `value`, an exact verbatim `evidence_quote` copied character-for-character from the document text, and `gap_reason: null`.',
    '3. Prefer quoting the shortest self-contained labeled phrase or line containing the value (for example "Due Date: 2025-10-14" or "Total Due: $5,230.29") rather than unrelated surrounding text.',
    '4. If a field does not appear in the document, set `value: null`, `evidence_quote: null`, and a concise `gap_reason` explaining that it is not stated in the document.',
    '5. Formatting: dates as YYYY-MM-DD, money with currency symbol (e.g. $2,350.00), percentages with % (e.g. 4.2%), numbers as digits (e.g. 24).',
  ].join('\n');

  const prompt = [
    `Document type: ${documentType}`,
    'Expected fields:',
    fieldList,
    '',
    'Document text:',
    '<<<DOCUMENT>>>',
    parsedText,
    '<<<END_DOCUMENT>>>',
  ].join('\n');

  return { instructions, prompt };
}
