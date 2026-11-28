import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CreateDocumentMetadataSchema,
  type DocumentDetailDto,
  type DocumentListItemDto,
  type DocumentProgressDto,
  type DocumentVersionSummary,
} from '@lomi/shared';
import { DocumentsService, type UploadedPdfFile } from './documents.service.js';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  list(): Promise<DocumentListItemDto[]> {
    return this.documents.listDocuments();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  create(
    @UploadedFile() file: UploadedPdfFile | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<DocumentDetailDto> {
    const parsed = CreateDocumentMetadataSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid document metadata',
        issues: parsed.error.issues,
      });
    }
    if (!file) {
      throw new BadRequestException('A PDF file must be uploaded in the "file" multipart field');
    }
    return this.documents.createDocument({
      type: parsed.data.type,
      title: parsed.data.title,
      file,
    });
  }

  @Get(':id')
  getOne(
    @Param('id') id: string,
    @Query('version') versionParam?: string,
  ): Promise<DocumentDetailDto> {
    const versionNumber = this.parseOptionalVersion(versionParam);
    return this.documents.getDocumentDetail(id, versionNumber);
  }

  @Get(':id/versions')
  listVersions(@Param('id') id: string): Promise<DocumentVersionSummary[]> {
    return this.documents.listVersions(id);
  }

  @Get(':id/versions/:versionNumber')
  getVersion(
    @Param('id') id: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
  ): Promise<DocumentDetailDto> {
    return this.documents.getDocumentDetail(id, versionNumber);
  }

  @Post(':id/versions')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  uploadVersion(
    @Param('id') id: string,
    @UploadedFile() file: UploadedPdfFile | undefined,
  ): Promise<DocumentDetailDto> {
    if (!file) {
      throw new BadRequestException('A PDF file must be uploaded in the "file" multipart field');
    }
    return this.documents.createVersion(id, file);
  }

  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  retry(@Param('id') id: string): Promise<DocumentDetailDto> {
    return this.documents.retryDocument(id);
  }

  @Get(':id/progress')
  getProgress(
    @Param('id') id: string,
    @Query('version') versionParam?: string,
  ): Promise<DocumentProgressDto> {
    const versionNumber = this.parseOptionalVersion(versionParam);
    return this.documents.getDocumentProgress(id, versionNumber);
  }

  private parseOptionalVersion(raw: string | undefined): number | undefined {
    if (raw === undefined || raw.trim() === '') {
      return undefined;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException('Query parameter "version" must be a positive integer');
    }
    return parsed;
  }
}
