import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CreateReviewRequestSchema, type ExtractedValueDto } from '@lomi/shared';
import { ReviewsService } from './reviews.service.js';

@Controller('values')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post(':id/review')
  @HttpCode(HttpStatus.CREATED)
  reviewValue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<ExtractedValueDto> {
    const parsed = CreateReviewRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid review payload',
        issues: parsed.error.issues,
      });
    }
    return this.reviews.createReview(id, parsed.data);
  }
}
