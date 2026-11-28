import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AiModule } from '@nestjs/ai';
import { FakeModel } from '@nestjs/ai/testing';
import { ExtractionCallError, LlmExtractionService } from './llm-extraction.service.js';
import { normalizeParsedText } from './domain/normalize.js';

const PARSED_INVOICE = normalizeParsedText(`
MERIDIAN OFFICE SUPPLIES LLC
Invoice Number: INV-2025-0847
Issue Date: 2025-09-14
Due Date: 2025-10-14
Total Due: $5,230.29
`);

async function createService(fakeModel: FakeModel): Promise<LlmExtractionService> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      AiModule.forRoot({
        models: {
          default: {
            model: fakeModel,
            pricing: { input: 0.15, output: 0.6 },
          },
        },
        defaults: {
          timeout: 5_000,
          retry: { attempts: 1, backoff: { delay: 0 } },
          budget: { maxTokens: 16_000, maxCost: 0.05 },
        },
      }),
    ],
    providers: [
      LlmExtractionService,
      {
        provide: ConfigService,
        useValue: {
          get: (key: string) => (key === 'LLM_MODEL' ? 'openai/gpt-4o-mini' : undefined),
        },
      },
    ],
  }).compile();

  return moduleRef.get(LlmExtractionService);
}

describe('LlmExtractionService (with @nestjs/ai/testing FakeModel)', () => {
  it('extracts structured fields with usage, cost, and validated offsets without hitting a live provider', async () => {
    const model = new FakeModel([
      {
        object: {
          invoice_number: {
            value: 'INV-2025-0847',
            evidence_quote: 'Invoice Number: INV-2025-0847',
            gap_reason: null,
          },
          issue_date: {
            value: '2025-09-14',
            evidence_quote: 'Issue Date: 2025-09-14',
            gap_reason: null,
          },
          due_date: {
            value: '2025-10-14',
            evidence_quote: 'Due Date: 2025-10-14',
            gap_reason: null,
          },
          vendor_name: {
            value: 'MERIDIAN OFFICE SUPPLIES LLC',
            evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC',
            gap_reason: null,
          },
          total_amount: {
            value: '$5,230.29',
            evidence_quote: 'Total Due: $5,230.29',
            gap_reason: null,
          },
        },
        usage: { inputTokens: 320, outputTokens: 140 },
      },
    ]);

    const service = await createService(model);
    const result = await service.extract('invoice', PARSED_INVOICE);

    expect(result.fields).toHaveLength(5);
    expect(result.fields.every((f) => f.value !== null && f.gapReason === null)).toBe(true);
    expect(result.inputTokens).toBe(320);
    expect(result.outputTokens).toBe(140);
    expect(result.totalTokens).toBe(460);
    expect(result.costUsd).toBeGreaterThan(0);
    expect(model.lastCall?.instructions).toContain('strict verbatim provenance');
    expect(model.lastCall?.options.responseFormat).toMatchObject({ type: 'json' });
  });

  it('converts a hallucinated quote from the model into a gap with evidence_not_found and keeps rejectedQuote', async () => {
    const model = new FakeModel([
      {
        object: {
          invoice_number: {
            value: 'INV-2025-0847',
            evidence_quote: 'Invoice Number: INV-2025-0847',
            gap_reason: null,
          },
          issue_date: {
            value: '2025-09-14',
            evidence_quote: 'Issue Date: 2025-09-14',
            gap_reason: null,
          },
          due_date: {
            value: '2025-10-14',
            evidence_quote: 'Due Date: 2025-10-14',
            gap_reason: null,
          },
          vendor_name: {
            value: 'MERIDIAN OFFICE SUPPLIES LLC',
            evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC',
            gap_reason: null,
          },
          total_amount: {
            value: '$9,999.99',
            evidence_quote: 'Amount Payable Immediately: $9,999.99',
            gap_reason: null,
          },
        },
      },
    ]);

    const service = await createService(model);
    const result = await service.extract('invoice', PARSED_INVOICE);

    const total = result.fields.find((f) => f.fieldKey === 'total_amount')!;
    expect(total.value).toBeNull();
    expect(total.evidenceQuote).toBeNull();
    expect(total.gapReason).toBe('evidence_not_found');
    expect(total.rejectedQuote).toBe('Amount Payable Immediately: $9,999.99');

    const invoiceNum = result.fields.find((f) => f.fieldKey === 'invoice_number')!;
    expect(invoiceNum.value).toBe('INV-2025-0847');
  });

  it('wraps schema/output failures in ExtractionCallError with raw model text preserved', async () => {
    const model = new FakeModel(['Sure! Here is your invoice data as plain text.']);
    const service = await createService(model);

    let caught: unknown;
    try {
      await service.extract('invoice', PARSED_INVOICE);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ExtractionCallError);
    expect((caught as ExtractionCallError).rawResponse).toContain('plain text');
  });
});
