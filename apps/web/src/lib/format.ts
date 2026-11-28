import type { DocumentType, ExtractionJobStatus } from '@lomi/shared';

export function isActiveExtractionStatus(status: ExtractionJobStatus): boolean {
  return status === 'queued' || status === 'extracting';
}

export function formatFieldLabel(fieldKey: string): string {
  return fieldKey
    .split('_')
    .map((part, idx) => {
      if (part === '1br') return '1BR';
      if (idx === 0) return part.charAt(0).toUpperCase() + part.slice(1);
      return part;
    })
    .join(' ');
}

export function formatDocumentType(type: DocumentType): string {
  switch (type) {
    case 'invoice':
      return 'Invoice';
    case 'lease':
      return 'Lease';
    case 'market_report':
      return 'Market report';
  }
}

export function formatJobStatus(status: ExtractionJobStatus): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'extracting':
      return 'Extracting';
    case 'extracted':
      return 'Extracted';
    case 'failed':
      return 'Failed';
    case 'superseded':
      return 'Superseded';
  }
}

export interface HighlightSegments {
  before: string;
  match: string;
  after: string;
  hasMatch: boolean;
}

export function splitTextForHighlight(
  parsedText: string,
  startOffset: number | null,
  endOffset: number | null,
): HighlightSegments {
  if (
    startOffset === null ||
    endOffset === null ||
    startOffset < 0 ||
    endOffset <= startOffset ||
    endOffset > parsedText.length
  ) {
    return { before: parsedText, match: '', after: '', hasMatch: false };
  }

  return {
    before: parsedText.slice(0, startOffset),
    match: parsedText.slice(startOffset, endOffset),
    after: parsedText.slice(endOffset),
    hasMatch: true,
  };
}
