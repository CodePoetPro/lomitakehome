import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In } from 'typeorm';
import type {
  DocumentDetailDto,
  DocumentListItemDto,
  DocumentProgressDto,
  DocumentType,
  DocumentVersionSummary,
} from '@lomi/shared';
import type { AppEnv } from '../config/env.js';
import {
  DocumentEntity,
  DocumentFileEntity,
  DocumentVersionEntity,
  ExtractedValueEntity,
  ExtractionJobEntity,
  ExtractionRunEntity,
  ReviewEntity,
} from '../database/entities/index.js';
import { ExtractionQueueService } from '../jobs/extraction-queue.service.js';
import {
  toDocumentDetail,
  toDocumentListItem,
  toExtractedValueDto,
  toVersionSummary,
} from './document-presenter.js';

export interface UploadedPdfFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly extractionQueue: ExtractionQueueService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  async createDocument(params: {
    type: DocumentType;
    title?: string;
    file: UploadedPdfFile;
  }): Promise<DocumentDetailDto> {
    this.assertNonEmptyFile(params.file);

    const documentId = randomUUID();
    const title =
      params.title?.trim() ||
      params.file.originalname.replace(/\.pdf$/i, '').trim() ||
      'Untitled document';
    const sha256 = createHash('sha256').update(params.file.buffer).digest('hex');
    const maxAttempts = this.config.get('WORKER_MAX_ATTEMPTS', { infer: true });

    const createdVersionId = await this.dataSource.transaction(async (manager) => {
      const docRepo = manager.getRepository(DocumentEntity);
      const versionRepo = manager.getRepository(DocumentVersionEntity);
      const fileRepo = manager.getRepository(DocumentFileEntity);
      const jobRepo = manager.getRepository(ExtractionJobEntity);

      const doc = docRepo.create({
        id: documentId,
        type: params.type,
        title,
        currentVersionId: null,
      });
      await docRepo.save(doc);

      const version = versionRepo.create({
        documentId,
        versionNumber: 1,
        originalFilename: params.file.originalname || 'document.pdf',
        mimeType: params.file.mimetype || 'application/pdf',
        fileSizeBytes: params.file.buffer.length,
        fileSha256: sha256,
        parsedText: null,
        normalizedText: null,
        pageCount: null,
      });
      const savedVersion = await versionRepo.save(version);

      await fileRepo.save(
        fileRepo.create({
          versionId: savedVersion.id,
          content: params.file.buffer,
        }),
      );

      await jobRepo.save(
        jobRepo.create({
          versionId: savedVersion.id,
          documentId,
          status: 'queued',
          attempts: 0,
          maxAttempts,
          workerId: null,
          leaseExpiresAt: null,
          lastError: null,
          startedAt: null,
          completedAt: null,
        }),
      );

      await docRepo.update({ id: documentId }, { currentVersionId: savedVersion.id });
      return savedVersion.id;
    });

    await this.extractionQueue.enqueueVersion(createdVersionId);
    return this.getDocumentDetail(documentId);
  }

  async createVersion(documentId: string, file: UploadedPdfFile): Promise<DocumentDetailDto> {
    this.assertNonEmptyFile(file);

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const maxAttempts = this.config.get('WORKER_MAX_ATTEMPTS', { infer: true });

    const createdVersionId = await this.dataSource.transaction(async (manager) => {
      const doc = await manager
        .getRepository(DocumentEntity)
        .createQueryBuilder('doc')
        .setLock('pessimistic_write')
        .where('doc.id = :documentId', { documentId })
        .getOne();

      if (!doc) {
        throw new NotFoundException(`Document ${documentId} not found`);
      }

      const rawMax = await manager
        .getRepository(DocumentVersionEntity)
        .createQueryBuilder('ver')
        .select('COALESCE(MAX(ver.version_number), 0)', 'maxVersion')
        .where('ver.document_id = :documentId', { documentId })
        .getRawOne<{ maxVersion: string }>();

      const nextVersionNumber = Number(rawMax?.maxVersion ?? 0) + 1;

      // Any earlier version still sitting in 'queued' is superseded immediately.
      // Any earlier version currently 'extracting' transitions to 'superseded' on claim/completion.
      await manager
        .createQueryBuilder()
        .update(ExtractionJobEntity)
        .set({
          status: 'superseded',
          leaseExpiresAt: null,
          workerId: null,
        })
        .where('document_id = :documentId', { documentId })
        .andWhere('status = :queued', { queued: 'queued' })
        .execute();

      const versionRepo = manager.getRepository(DocumentVersionEntity);
      const savedVersion = await versionRepo.save(
        versionRepo.create({
          documentId,
          versionNumber: nextVersionNumber,
          originalFilename: file.originalname || `document-v${nextVersionNumber}.pdf`,
          mimeType: file.mimetype || 'application/pdf',
          fileSizeBytes: file.buffer.length,
          fileSha256: sha256,
          parsedText: null,
          normalizedText: null,
          pageCount: null,
        }),
      );

      await manager.getRepository(DocumentFileEntity).save(
        manager.getRepository(DocumentFileEntity).create({
          versionId: savedVersion.id,
          content: file.buffer,
        }),
      );

      await manager.getRepository(ExtractionJobEntity).save(
        manager.getRepository(ExtractionJobEntity).create({
          versionId: savedVersion.id,
          documentId,
          status: 'queued',
          attempts: 0,
          maxAttempts,
          workerId: null,
          leaseExpiresAt: null,
          lastError: null,
          startedAt: null,
          completedAt: null,
        }),
      );

      await manager
        .getRepository(DocumentEntity)
        .update({ id: documentId }, { currentVersionId: savedVersion.id });

      return savedVersion.id;
    });

    await this.extractionQueue.enqueueVersion(createdVersionId);
    return this.getDocumentDetail(documentId);
  }

  async retryDocument(documentId: string): Promise<DocumentDetailDto> {
    const retryVersionId = await this.dataSource.transaction(async (manager) => {
      const doc = await manager
        .getRepository(DocumentEntity)
        .createQueryBuilder('doc')
        .setLock('pessimistic_write')
        .where('doc.id = :documentId', { documentId })
        .getOne();

      if (!doc || !doc.currentVersionId) {
        throw new NotFoundException(`Document ${documentId} not found`);
      }

      const job = await manager
        .getRepository(ExtractionJobEntity)
        .createQueryBuilder('job')
        .setLock('pessimistic_write')
        .where('job.version_id = :versionId', { versionId: doc.currentVersionId })
        .getOne();

      if (!job) {
        throw new NotFoundException(`Extraction job for document ${documentId} not found`);
      }

      if (job.status !== 'failed') {
        throw new ConflictException(
          `Document ${documentId} cannot be retried from status "${job.status}"`,
        );
      }

      await manager.getRepository(ExtractionJobEntity).update(
        { id: job.id },
        {
          status: 'queued',
          attempts: 0,
          workerId: null,
          leaseExpiresAt: null,
          lastError: null,
          completedAt: null,
        },
      );

      return job.versionId;
    });

    await this.extractionQueue.enqueueVersion(retryVersionId);
    return this.getDocumentDetail(documentId);
  }

  async listDocuments(): Promise<DocumentListItemDto[]> {
    const docs = await this.dataSource.getRepository(DocumentEntity).find({
      order: { createdAt: 'DESC' },
    });
    if (docs.length === 0) {
      return [];
    }

    const currentVersionIds = docs
      .map((d) => d.currentVersionId)
      .filter((id): id is string => id !== null);

    const [versions, jobs, values] = await Promise.all([
      currentVersionIds.length > 0
        ? this.dataSource.getRepository(DocumentVersionEntity).find({
            where: { id: In(currentVersionIds) },
          })
        : Promise.resolve([]),
      currentVersionIds.length > 0
        ? this.dataSource.getRepository(ExtractionJobEntity).find({
            where: { versionId: In(currentVersionIds) },
          })
        : Promise.resolve([]),
      currentVersionIds.length > 0
        ? this.dataSource.getRepository(ExtractedValueEntity).find({
            where: { versionId: In(currentVersionIds) },
          })
        : Promise.resolve([]),
    ]);

    const valueIds = values.map((v) => v.id);
    const reviews =
      valueIds.length > 0
        ? await this.dataSource.getRepository(ReviewEntity).find({
            where: { extractedValueId: In(valueIds) },
          })
        : [];

    const versionById = new Map(versions.map((v) => [v.id, v]));
    const jobByVersionId = new Map(jobs.map((j) => [j.versionId, j]));
    const reviewsByValueId = new Map<string, ReviewEntity[]>();
    for (const review of reviews) {
      const bucket = reviewsByValueId.get(review.extractedValueId) ?? [];
      bucket.push(review);
      reviewsByValueId.set(review.extractedValueId, bucket);
    }

    const valuesByVersionId = new Map<string, ExtractedValueEntity[]>();
    for (const value of values) {
      const bucket = valuesByVersionId.get(value.versionId) ?? [];
      bucket.push(value);
      valuesByVersionId.set(value.versionId, bucket);
    }

    const emptyPrev = new Map<string, { value: ExtractedValueEntity; versionNumber: number }>();

    const results: DocumentListItemDto[] = [];
    for (const doc of docs) {
      if (!doc.currentVersionId) continue;
      const currentVersion = versionById.get(doc.currentVersionId);
      const currentJob = jobByVersionId.get(doc.currentVersionId);
      if (!currentVersion || !currentJob) continue;

      const versionValues = (valuesByVersionId.get(currentVersion.id) ?? []).map((val) =>
        toExtractedValueDto(val, reviewsByValueId, emptyPrev),
      );

      results.push(
        toDocumentListItem({
          doc,
          currentVersion,
          currentJob,
          values: versionValues,
        }),
      );
    }

    return results;
  }

  async getDocumentDetail(
    documentId: string,
    requestedVersionNumber?: number,
  ): Promise<DocumentDetailDto> {
    const doc = await this.dataSource.getRepository(DocumentEntity).findOne({
      where: { id: documentId },
    });
    if (!doc) {
      throw new NotFoundException(`Document ${documentId} not found`);
    }

    const versions = await this.dataSource.getRepository(DocumentVersionEntity).find({
      where: { documentId },
      order: { versionNumber: 'DESC' },
    });
    if (versions.length === 0) {
      throw new NotFoundException(`Document ${documentId} has no versions`);
    }

    const versionIds = versions.map((v) => v.id);
    const jobs = await this.dataSource.getRepository(ExtractionJobEntity).find({
      where: { versionId: In(versionIds) },
    });
    const jobByVersionId = new Map(jobs.map((j) => [j.versionId, j]));

    const currentVersion =
      versions.find((v) => v.id === doc.currentVersionId) ?? versions[0];
    const currentJob = jobByVersionId.get(currentVersion.id);
    if (!currentJob) {
      throw new NotFoundException(`Extraction job missing for document ${documentId}`);
    }

    const viewedVersion =
      requestedVersionNumber !== undefined
        ? versions.find((v) => v.versionNumber === requestedVersionNumber)
        : currentVersion;

    if (!viewedVersion) {
      throw new NotFoundException(
        `Version ${requestedVersionNumber} not found for document ${documentId}`,
      );
    }
    const viewedJob = jobByVersionId.get(viewedVersion.id);
    if (!viewedJob) {
      throw new NotFoundException(`Extraction job missing for version ${viewedVersion.id}`);
    }

    const [values, runs] = await Promise.all([
      this.dataSource.getRepository(ExtractedValueEntity).find({
        where: { versionId: viewedVersion.id },
      }),
      this.dataSource.getRepository(ExtractionRunEntity).find({
        where: { versionId: viewedVersion.id },
        order: { createdAt: 'DESC' },
      }),
    ]);

    const prevValueIds = values
      .map((v) => v.previousValueId)
      .filter((id): id is string => id !== null);

    const previousValues =
      prevValueIds.length > 0
        ? await this.dataSource.getRepository(ExtractedValueEntity).find({
            where: { id: In(prevValueIds) },
          })
        : [];

    const versionNumberById = new Map(versions.map((v) => [v.id, v.versionNumber]));
    const previousValuesById = new Map(
      previousValues.map((pv) => [
        pv.id,
        {
          value: pv,
          versionNumber: versionNumberById.get(pv.versionId) ?? 0,
        },
      ]),
    );

    const allValueIds = [...values.map((v) => v.id), ...previousValues.map((pv) => pv.id)];
    const reviews =
      allValueIds.length > 0
        ? await this.dataSource.getRepository(ReviewEntity).find({
            where: { extractedValueId: In(allValueIds) },
          })
        : [];

    const reviewsByValueId = new Map<string, ReviewEntity[]>();
    for (const review of reviews) {
      const bucket = reviewsByValueId.get(review.extractedValueId) ?? [];
      bucket.push(review);
      reviewsByValueId.set(review.extractedValueId, bucket);
    }

    const valueDtos = values.map((val) =>
      toExtractedValueDto(val, reviewsByValueId, previousValuesById),
    );

    const versionPairs = versions
      .map((version) => {
        const job = jobByVersionId.get(version.id);
        return job ? { version, job } : null;
      })
      .filter((pair): pair is { version: DocumentVersionEntity; job: ExtractionJobEntity } =>
        Boolean(pair),
      );

    return toDocumentDetail({
      doc,
      currentVersion,
      currentJob,
      viewedVersion,
      viewedJob,
      versions: versionPairs,
      values: valueDtos,
      runs,
    });
  }

  async listVersions(documentId: string): Promise<DocumentVersionSummary[]> {
    const doc = await this.dataSource.getRepository(DocumentEntity).findOne({
      where: { id: documentId },
    });
    if (!doc) {
      throw new NotFoundException(`Document ${documentId} not found`);
    }

    const versions = await this.dataSource.getRepository(DocumentVersionEntity).find({
      where: { documentId },
      order: { versionNumber: 'DESC' },
    });
    const jobs = await this.dataSource.getRepository(ExtractionJobEntity).find({
      where: { versionId: In(versions.map((v) => v.id)) },
    });
    const jobByVersionId = new Map(jobs.map((j) => [j.versionId, j]));

    return versions
      .map((version) => {
        const job = jobByVersionId.get(version.id);
        return job ? toVersionSummary(version, job) : null;
      })
      .filter((item): item is DocumentVersionSummary => item !== null);
  }

  async getDocumentProgress(
    documentId: string,
    versionNumber?: number,
  ): Promise<DocumentProgressDto> {
    const detail = await this.getDocumentDetail(documentId, versionNumber);
    return detail.progress;
  }

  private assertNonEmptyFile(file: UploadedPdfFile | undefined): asserts file is UploadedPdfFile {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('A non-empty PDF file is required in the "file" field');
    }
  }
}
