import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { DocumentTypeSchema } from '@lomi/shared';
import { createDataSource } from './data-source.js';
import {
  DocumentEntity,
  DocumentFileEntity,
  DocumentVersionEntity,
  ExtractionJobEntity,
} from './entities/index.js';

const FixtureManifestSchema = z.array(
  z.object({
    id: z.string().min(1),
    type: DocumentTypeSchema,
    title: z.string().min(1),
    versions: z.array(
      z.object({
        version: z.number().int().min(1),
        file: z.string().min(1),
        note: z.string().optional(),
      }),
    ),
  }),
);

export function resolveFixturesDir(): string {
  const candidates = [
    process.env.FIXTURES_DIR,
    resolve(process.cwd(), 'fixtures'),
    resolve(process.cwd(), '../../fixtures'),
    '/app/fixtures',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'documents.json'))) {
      return candidate;
    }
  }
  throw new Error(`Could not locate fixtures/documents.json in: ${candidates.join(', ')}`);
}

export async function seedFixtures(
  dataSource: DataSource,
  fixturesDir = resolveFixturesDir(),
): Promise<{ seeded: string[]; skipped: string[] }> {
  const manifestRaw = readFileSync(join(fixturesDir, 'documents.json'), 'utf8');
  const manifest = FixtureManifestSchema.parse(JSON.parse(manifestRaw));
  const maxAttempts = Number(process.env.WORKER_MAX_ATTEMPTS ?? 3);

  const seeded: string[] = [];
  const skipped: string[] = [];

  for (const item of manifest) {
    const v1 = item.versions.find((v) => v.version === 1);
    if (!v1) {
      continue;
    }

    const pdfPath = join(fixturesDir, v1.file);
    const content = readFileSync(pdfPath);
    const sha256 = createHash('sha256').update(content).digest('hex');

    const inserted = await dataSource.transaction(async (manager) => {
      const docRepo = manager.getRepository(DocumentEntity);
      const existing = await docRepo.findOne({ where: { id: item.id } });
      if (existing) {
        return false;
      }

      await docRepo.save(
        docRepo.create({
          id: item.id,
          type: item.type,
          title: item.title,
          currentVersionId: null,
        }),
      );

      const versionRepo = manager.getRepository(DocumentVersionEntity);
      const savedVersion = await versionRepo.save(
        versionRepo.create({
          documentId: item.id,
          versionNumber: 1,
          originalFilename: basename(v1.file),
          mimeType: 'application/pdf',
          fileSizeBytes: content.length,
          fileSha256: sha256,
          parsedText: null,
          normalizedText: null,
          pageCount: null,
        }),
      );

      await manager.getRepository(DocumentFileEntity).save(
        manager.getRepository(DocumentFileEntity).create({
          versionId: savedVersion.id,
          content,
        }),
      );

      await manager.getRepository(ExtractionJobEntity).save(
        manager.getRepository(ExtractionJobEntity).create({
          versionId: savedVersion.id,
          documentId: item.id,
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

      await docRepo.update({ id: item.id }, { currentVersionId: savedVersion.id });
      return true;
    });

    if (inserted) {
      seeded.push(item.id);
    } else {
      skipped.push(item.id);
    }
  }

  return { seeded, skipped };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('/seed.js') || process.argv[1].endsWith('/seed.ts'));

if (isDirectRun) {
  const dataSource = createDataSource();
  dataSource
    .initialize()
    .then(() => seedFixtures(dataSource))
    .then(({ seeded, skipped }) => {
      console.log(
        `[seed] Seeded ${seeded.length} document(s): ${seeded.join(', ') || 'none'}; skipped existing: ${skipped.join(', ') || 'none'}`,
      );
    })
    .finally(() => dataSource.destroy())
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}
