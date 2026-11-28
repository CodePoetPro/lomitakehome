import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { DocumentEntity } from './document.entity.js';
import type { DocumentFileEntity } from './document-file.entity.js';
import type { ExtractionJobEntity } from './extraction-job.entity.js';
import type { ExtractedValueEntity } from './extracted-value.entity.js';

@Entity({ name: 'document_versions' })
export class DocumentVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'document_id', type: 'varchar', length: 64 })
  documentId: string;

  @Column({ name: 'version_number', type: 'integer' })
  versionNumber: number;

  @Column({ name: 'original_filename', type: 'varchar', length: 255 })
  originalFilename: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 128, default: 'application/pdf' })
  mimeType: string;

  @Column({ name: 'file_size_bytes', type: 'integer' })
  fileSizeBytes: number;

  @Column({ name: 'file_sha256', type: 'char', length: 64 })
  fileSha256: string;

  @Column({ name: 'parsed_text', type: 'text', nullable: true })
  parsedText: string | null;

  @Column({ name: 'normalized_text', type: 'text', nullable: true })
  normalizedText: string | null;

  @Column({ name: 'page_count', type: 'integer', nullable: true })
  pageCount: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne('DocumentEntity', 'versions', { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'document_id' })
  document?: DocumentEntity;

  @OneToOne('DocumentFileEntity', 'version')
  file?: DocumentFileEntity;

  @OneToOne('ExtractionJobEntity', 'version')
  extractionJob?: ExtractionJobEntity;

  @OneToMany('ExtractedValueEntity', 'version')
  extractedValues?: ExtractedValueEntity[];
}
