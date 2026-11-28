import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiOutputError, AiService } from '@nestjs/ai';
import type { DocumentType } from '@lomi/shared';
import type { AppEnv } from '../config/env.js';
import {
  buildExtractionPrompt,
  buildExtractionSchema,
  validateAllEvidence,
  type ValidatedFieldExtraction,
} from './domain/index.js';

export interface LlmExtractionOutput {
  fields: ValidatedFieldExtraction[];
  normalizedText: string;
  instructions: string;
  prompt: string;
  rawResponse: string;
  modelName: string;
  provider: string | null;
  modelId: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
  durationMs: number;
}

export class ExtractionCallError extends Error {
  readonly instructions: string;
  readonly prompt: string;
  readonly rawResponse: string | null;
  readonly modelName: string;
  readonly modelId: string;
  readonly durationMs: number;
  readonly retryable: boolean;

  constructor(params: {
    message: string;
    instructions: string;
    prompt: string;
    rawResponse: string | null;
    modelName: string;
    modelId: string;
    durationMs: number;
    retryable: boolean;
    cause?: unknown;
  }) {
    super(params.message, { cause: params.cause });
    this.name = 'ExtractionCallError';
    this.instructions = params.instructions;
    this.prompt = params.prompt;
    this.rawResponse = params.rawResponse;
    this.modelName = params.modelName;
    this.modelId = params.modelId;
    this.durationMs = params.durationMs;
    this.retryable = params.retryable;
  }
}

@Injectable()
export class LlmExtractionService {
  constructor(
    private readonly ai: AiService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  async extract(
    documentType: DocumentType,
    parsedText: string,
    abortSignal?: AbortSignal,
  ): Promise<LlmExtractionOutput> {
    const { instructions, prompt } = buildExtractionPrompt(documentType, parsedText);
    const schema = buildExtractionSchema(documentType);
    const configuredModelId = this.config.get('LLM_MODEL', { infer: true });
    const startedAt = Date.now();

    try {
      const result = await this.ai.generateObject({
        model: 'default',
        label: `extract:${documentType}`,
        schema,
        schemaName: `${documentType}_extraction`,
        schemaDescription: `Structured extraction with verbatim evidence quotes for ${documentType}`,
        instructions,
        prompt,
        temperature: 0,
        ...(abortSignal ? { abortSignal } : {}),
      });

      const durationMs = Date.now() - startedAt;
      const { normalizedText, fields } = validateAllEvidence(
        documentType,
        parsedText,
        result.object,
      );

      return {
        fields,
        normalizedText,
        instructions,
        prompt,
        rawResponse: result.text || JSON.stringify(result.object),
        modelName: result.model.name ?? 'default',
        provider: result.model.provider ?? null,
        modelId: result.model.modelId || configuredModelId,
        inputTokens: result.usage?.inputTokens ?? null,
        outputTokens: result.usage?.outputTokens ?? null,
        totalTokens: result.usage?.totalTokens ?? null,
        costUsd: result.cost ?? null,
        durationMs,
      };
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const rawResponse = error instanceof AiOutputError ? error.text : null;
      const message = error instanceof Error ? error.message : String(error);
      const isMissingKey = message.includes('Missing OPENROUTER_API_KEY');

      throw new ExtractionCallError({
        message,
        instructions,
        prompt,
        rawResponse,
        modelName: 'default',
        modelId: configuredModelId,
        durationMs,
        retryable: !isMissingKey,
        cause: error,
      });
    }
  }
}
