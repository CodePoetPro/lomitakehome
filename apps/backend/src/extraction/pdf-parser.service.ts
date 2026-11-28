import { Injectable } from '@nestjs/common';
import { extractText, getDocumentProxy } from 'unpdf';
import { normalizeForMatching, normalizeParsedText } from './domain/normalize.js';

export class PdfParseError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PdfParseError';
  }
}

export interface ParsedPdfResult {
  rawText: string;
  parsedText: string;
  normalizedText: string;
  pageCount: number;
}

@Injectable()
export class PdfParserService {
  async parse(pdfBuffer: Buffer): Promise<ParsedPdfResult> {
    if (!pdfBuffer || pdfBuffer.length === 0) {
      throw new PdfParseError('PDF file is empty');
    }

    try {
      const pdf = await getDocumentProxy(new Uint8Array(pdfBuffer));
      const { totalPages, text } = await extractText(pdf, { mergePages: true });
      const rawText = typeof text === 'string' ? text : '';
      const parsedText = normalizeParsedText(rawText);
      const normalizedText = normalizeForMatching(parsedText);

      if (normalizedText.length === 0) {
        throw new PdfParseError('PDF contains no extractable text layer');
      }

      return {
        rawText,
        parsedText,
        normalizedText,
        pageCount: totalPages,
      };
    } catch (error) {
      if (error instanceof PdfParseError) {
        throw error;
      }
      throw new PdfParseError(
        `Failed to parse PDF: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }
}
