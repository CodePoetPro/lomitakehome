import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import type { CreateReviewRequest, ExtractedValueDto } from '@lomi/shared';
import {
  DocumentEntity,
  DocumentVersionEntity,
  ExtractedValueEntity,
  ReviewEntity,
} from '../database/entities/index.js';
import { toExtractedValueDto } from '../documents/document-presenter.js';

@Injectable()
export class ReviewsService {
  constructor(private readonly dataSource: DataSource) {}

  async createReview(
    extractedValueId: string,
    payload: CreateReviewRequest,
  ): Promise<ExtractedValueDto> {
    const valueEntity = await this.dataSource.transaction(async (manager) => {
      const valueRepo = manager.getRepository(ExtractedValueEntity);
      const value = await valueRepo.findOne({ where: { id: extractedValueId } });
      if (!value) {
        throw new NotFoundException(`Extracted value ${extractedValueId} not found`);
      }

      const reviewRepo = manager.getRepository(ReviewEntity);
      const note = payload.note?.trim() || null;

      await reviewRepo.save(
        reviewRepo.create({
          extractedValueId: value.id,
          action: payload.action,
          correctedValue: payload.action === 'correct' ? payload.correctedValue.trim() : null,
          note,
          carriedOver: false,
          sourceReviewId: null,
        }),
      );

      const version = await manager.getRepository(DocumentVersionEntity).findOne({
        where: { id: value.versionId },
      });
      if (version) {
        await manager
          .getRepository(DocumentEntity)
          .update({ id: version.documentId }, { updatedAt: new Date() });
      }

      return value;
    });

    const valueIds = [valueEntity.id];
    const previousValuesById = new Map<
      string,
      { value: ExtractedValueEntity; versionNumber: number }
    >();

    if (valueEntity.previousValueId) {
      const prevValue = await this.dataSource.getRepository(ExtractedValueEntity).findOne({
        where: { id: valueEntity.previousValueId },
      });
      if (prevValue) {
        const prevVersion = await this.dataSource.getRepository(DocumentVersionEntity).findOne({
          where: { id: prevValue.versionId },
        });
        previousValuesById.set(prevValue.id, {
          value: prevValue,
          versionNumber: prevVersion?.versionNumber ?? 0,
        });
        valueIds.push(prevValue.id);
      }
    }

    const reviews = await this.dataSource.getRepository(ReviewEntity).find({
      where: { extractedValueId: In(valueIds) },
    });
    const reviewsByValueId = new Map<string, ReviewEntity[]>();
    for (const review of reviews) {
      const bucket = reviewsByValueId.get(review.extractedValueId) ?? [];
      bucket.push(review);
      reviewsByValueId.set(review.extractedValueId, bucket);
    }

    return toExtractedValueDto(valueEntity, reviewsByValueId, previousValuesById);
  }
}
