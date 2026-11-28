import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AiModule } from '@nestjs/ai';
import { LlmExtractionService } from '../src/extraction/llm-extraction.service.js';
import { PdfParserService } from '../src/extraction/pdf-parser.service.js';

const apiKey = process.env.LLM_API_KEY?.trim() || process.env.OPENROUTER_API_KEY?.trim();
const describeLive = apiKey ? describe : describe.skip;

describeLive('Live OpenRouter LLM smoke test', () => {
  it('extracts all 5 fields verbatim from fixtures/documents/invoice-001.pdf', async () => {
    const baseURL = process.env.LLM_BASE_URL ?? 'https://openrouter.ai/api/v1';
    const modelId = process.env.LLM_MODEL ?? 'openai/gpt-4o-mini';

    const provider = createOpenAICompatible({
      name: 'openrouter',
      baseURL,
      apiKey: apiKey!,
      supportsStructuredOutputs: true,
      includeUsage: true,
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        AiModule.forRoot({
          models: {
            default: {
              model: provider(modelId),
              pricing: { input: 0.15, output: 0.6 },
              maxOutputTokens: 2000,
            },
          },
          defaults: {
            timeout: 45_000,
            retry: { attempts: 2 },
            budget: { maxTokens: 16_000, maxCost: 0.05 },
          },
        }),
      ],
      providers: [
        PdfParserService,
        LlmExtractionService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => (key === 'LLM_MODEL' ? modelId : undefined),
          },
        },
      ],
    }).compile();

    const parser = moduleRef.get(PdfParserService);
    const llm = moduleRef.get(LlmExtractionService);

    const pdfBytes = readFileSync(resolve(process.cwd(), '../../fixtures/documents/invoice-001.pdf'));
    const parsed = await parser.parse(pdfBytes);
    const result = await llm.extract('invoice', parsed.parsedText);

    expect(result.fields).toHaveLength(5);
    const byKey = new Map(result.fields.map((f) => [f.fieldKey, f]));
    expect(byKey.get('invoice_number')?.value).toContain('INV-2025-0847');
    expect(byKey.get('due_date')?.value).toContain('2025-10-14');
    expect(byKey.get('total_amount')?.value).toContain('5,230.29');
    expect(result.fields.every((f) => f.gapReason === null && f.evidenceQuote !== null)).toBe(true);
  }, 60_000);
});
