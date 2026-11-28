import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { ChangeStatus, FieldValueType } from '@lomi/shared';
import type { DocumentVersionEntity } from './document-version.entity.js';
import type { ExtractionRunEntity } from './extraction-run.entity.js';
import type { ReviewEntity } from './review.entity.js';

@Entity({ name: 'extracted_values' })
export class ExtractedValueEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'version_id', type: 'uuid' })
  versionId: string;

  @Column({ name: 'run_id', type: 'uuid' })
  runId: string;

  @Column({ name: 'field_key', type: 'varchar', length: 64 })
  fieldKey: string;

  @Column({ name: 'field_type', type: 'varchar', length: 32 })
  fieldType: FieldValueType;

  @Column({ type: 'text', nullable: true })
  value: string | null;

  @Column({ name: 'evidence_quote', type: 'text', nullable: true })
  evidenceQuote: string | null;

  @Column({ name: 'normalized_quote', type: 'text', nullable: true })
  normalizedQuote: string | null;

  @Column({ name: 'evidence_start_offset', type: 'integer', nullable: true })
  evidenceStartOffset: number | null;

  @Column({ name: 'evidence_end_offset', type: 'integer', nullable: true })
  evidenceEndOffset: number | null;

  @Column({ name: 'gap_reason', type: 'varchar', length: 128, nullable: true })
  gapReason: string | null;

  @Column({ name: 'rejected_quote', type: 'text', nullable: true })
  rejectedQuote: string | null;

  @Column({ name: 'change_status', type: 'varchar', length: 24, default: 'new' })
  changeStatus: ChangeStatus;

  @Column({ name: 'previous_value_id', type: 'uuid', nullable: true })
  previousValueId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne('DocumentVersionEntity', 'extractedValues', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'version_id' })
  version?: DocumentVersionEntity;

  @ManyToOne('ExtractionRunEntity', { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'run_id' })
  run?: ExtractionRunEntity;

  @ManyToOne('ExtractedValueEntity', { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'previous_value_id' })
  previousValue?: ExtractedValueEntity | null;

  @OneToMany('ReviewEntity', 'extractedValue')
  reviews?: ReviewEntity[];
}
