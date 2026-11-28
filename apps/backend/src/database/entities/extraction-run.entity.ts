import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { DocumentVersionEntity } from './document-version.entity.js';
import type { ExtractionJobEntity } from './extraction-job.entity.js';

@Entity({ name: 'extraction_runs' })
export class ExtractionRunEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'job_id', type: 'uuid' })
  jobId: string;

  @Column({ name: 'version_id', type: 'uuid' })
  versionId: string;

  @Column({ name: 'attempt_number', type: 'integer' })
  attemptNumber: number;

  @Column({ name: 'model_name', type: 'varchar', length: 64 })
  modelName: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  provider: string | null;

  @Column({ name: 'model_id', type: 'varchar', length: 128 })
  modelId: string;

  @Column({ type: 'text' })
  instructions: string;

  @Column({ type: 'text' })
  prompt: string;

  @Column({ name: 'raw_response', type: 'text', nullable: true })
  rawResponse: string | null;

  @Column({ type: 'varchar', length: 24 })
  status: 'succeeded' | 'failed';

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ name: 'input_tokens', type: 'integer', nullable: true })
  inputTokens: number | null;

  @Column({ name: 'output_tokens', type: 'integer', nullable: true })
  outputTokens: number | null;

  @Column({ name: 'total_tokens', type: 'integer', nullable: true })
  totalTokens: number | null;

  @Column({ name: 'cost_usd', type: 'numeric', precision: 12, scale: 6, nullable: true })
  costUsd: string | null;

  @Column({ name: 'duration_ms', type: 'integer', nullable: true })
  durationMs: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne('ExtractionJobEntity', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id' })
  job?: ExtractionJobEntity;

  @ManyToOne('DocumentVersionEntity', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'version_id' })
  version?: DocumentVersionEntity;
}
