import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { ReviewAction } from '@lomi/shared';
import type { ExtractedValueEntity } from './extracted-value.entity.js';

@Entity({ name: 'reviews' })
export class ReviewEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'extracted_value_id', type: 'uuid' })
  extractedValueId: string;

  @Column({ type: 'varchar', length: 16 })
  action: ReviewAction;

  @Column({ name: 'corrected_value', type: 'text', nullable: true })
  correctedValue: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'carried_over', type: 'boolean', default: false })
  carriedOver: boolean;

  @Column({ name: 'source_review_id', type: 'uuid', nullable: true })
  sourceReviewId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne('ExtractedValueEntity', 'reviews', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'extracted_value_id' })
  extractedValue?: ExtractedValueEntity;

  @ManyToOne('ReviewEntity', { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'source_review_id' })
  sourceReview?: ReviewEntity | null;
}
