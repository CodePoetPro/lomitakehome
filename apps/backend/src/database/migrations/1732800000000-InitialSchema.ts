import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1732800000000 implements MigrationInterface {
  name = 'InitialSchema1732800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

    await queryRunner.query(`
      CREATE TABLE "documents" (
        "id" varchar(64) PRIMARY KEY,
        "type" varchar(32) NOT NULL,
        "title" varchar(255) NOT NULL,
        "current_version_id" uuid NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "chk_documents_type" CHECK ("type" IN ('invoice', 'lease', 'market_report'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_documents_created_at" ON "documents" ("created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE "document_versions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "document_id" varchar(64) NOT NULL,
        "version_number" integer NOT NULL,
        "original_filename" varchar(255) NOT NULL,
        "mime_type" varchar(128) NOT NULL DEFAULT 'application/pdf',
        "file_size_bytes" integer NOT NULL,
        "file_sha256" char(64) NOT NULL,
        "parsed_text" text NULL,
        "normalized_text" text NULL,
        "page_count" integer NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_document_versions_document" FOREIGN KEY ("document_id") REFERENCES "documents" ("id") ON DELETE RESTRICT,
        CONSTRAINT "uq_document_versions_doc_ver" UNIQUE ("document_id", "version_number"),
        CONSTRAINT "chk_document_versions_number" CHECK ("version_number" >= 1)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_document_versions_doc_ver_desc"
      ON "document_versions" ("document_id", "version_number" DESC)
    `);

    await queryRunner.query(`
      ALTER TABLE "documents"
      ADD CONSTRAINT "fk_documents_current_version"
      FOREIGN KEY ("current_version_id")
      REFERENCES "document_versions" ("id")
      ON DELETE SET NULL
      DEFERRABLE INITIALLY DEFERRED
    `);

    await queryRunner.query(`
      CREATE TABLE "document_files" (
        "version_id" uuid PRIMARY KEY,
        "content" bytea NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_document_files_version" FOREIGN KEY ("version_id") REFERENCES "document_versions" ("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "extraction_jobs" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "version_id" uuid NOT NULL,
        "document_id" varchar(64) NOT NULL,
        "status" varchar(24) NOT NULL,
        "attempts" integer NOT NULL DEFAULT 0,
        "max_attempts" integer NOT NULL DEFAULT 3,
        "worker_id" varchar(128) NULL,
        "lease_expires_at" timestamptz NULL,
        "last_error" text NULL,
        "started_at" timestamptz NULL,
        "completed_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_extraction_jobs_version" UNIQUE ("version_id"),
        CONSTRAINT "fk_extraction_jobs_version" FOREIGN KEY ("version_id") REFERENCES "document_versions" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_extraction_jobs_document" FOREIGN KEY ("document_id") REFERENCES "documents" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_extraction_jobs_status" CHECK ("status" IN ('queued', 'extracting', 'extracted', 'failed', 'superseded')),
        CONSTRAINT "chk_extraction_jobs_attempts" CHECK ("attempts" >= 0 AND "max_attempts" >= 1)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_extraction_jobs_reconciler"
      ON "extraction_jobs" ("status", "lease_expires_at")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_extraction_jobs_doc_status"
      ON "extraction_jobs" ("document_id", "status")
    `);

    await queryRunner.query(`
      CREATE TABLE "extraction_runs" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "job_id" uuid NOT NULL,
        "version_id" uuid NOT NULL,
        "attempt_number" integer NOT NULL,
        "model_name" varchar(64) NOT NULL,
        "provider" varchar(64) NULL,
        "model_id" varchar(128) NOT NULL,
        "instructions" text NOT NULL,
        "prompt" text NOT NULL,
        "raw_response" text NULL,
        "status" varchar(24) NOT NULL,
        "error_message" text NULL,
        "input_tokens" integer NULL,
        "output_tokens" integer NULL,
        "total_tokens" integer NULL,
        "cost_usd" numeric(12, 6) NULL,
        "duration_ms" integer NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_extraction_runs_job" FOREIGN KEY ("job_id") REFERENCES "extraction_jobs" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_extraction_runs_version" FOREIGN KEY ("version_id") REFERENCES "document_versions" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_extraction_runs_status" CHECK ("status" IN ('succeeded', 'failed'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_extraction_runs_version_created"
      ON "extraction_runs" ("version_id", "created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE "extracted_values" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "version_id" uuid NOT NULL,
        "run_id" uuid NOT NULL,
        "field_key" varchar(64) NOT NULL,
        "field_type" varchar(32) NOT NULL,
        "value" text NULL,
        "evidence_quote" text NULL,
        "normalized_quote" text NULL,
        "evidence_start_offset" integer NULL,
        "evidence_end_offset" integer NULL,
        "gap_reason" varchar(128) NULL,
        "rejected_quote" text NULL,
        "change_status" varchar(24) NOT NULL DEFAULT 'new',
        "previous_value_id" uuid NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_extracted_values_version_field" UNIQUE ("version_id", "field_key"),
        CONSTRAINT "fk_extracted_values_version" FOREIGN KEY ("version_id") REFERENCES "document_versions" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_extracted_values_run" FOREIGN KEY ("run_id") REFERENCES "extraction_runs" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_extracted_values_previous" FOREIGN KEY ("previous_value_id") REFERENCES "extracted_values" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_extracted_values_change_status" CHECK ("change_status" IN ('new', 'unchanged', 'changed')),
        CONSTRAINT "chk_extracted_values_gap_invariant" CHECK (
          ("value" IS NULL AND "gap_reason" IS NOT NULL)
          OR (
            "value" IS NOT NULL
            AND "evidence_quote" IS NOT NULL
            AND "normalized_quote" IS NOT NULL
            AND "gap_reason" IS NULL
          )
        )
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_extracted_values_version"
      ON "extracted_values" ("version_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "reviews" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "extracted_value_id" uuid NOT NULL,
        "action" varchar(16) NOT NULL,
        "corrected_value" text NULL,
        "note" text NULL,
        "carried_over" boolean NOT NULL DEFAULT false,
        "source_review_id" uuid NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_reviews_extracted_value" FOREIGN KEY ("extracted_value_id") REFERENCES "extracted_values" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reviews_source_review" FOREIGN KEY ("source_review_id") REFERENCES "reviews" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_reviews_action" CHECK ("action" IN ('approve', 'correct')),
        CONSTRAINT "chk_reviews_action_value" CHECK (
          ("action" = 'approve' AND "corrected_value" IS NULL)
          OR ("action" = 'correct' AND "corrected_value" IS NOT NULL AND length(trim("corrected_value")) > 0)
        ),
        CONSTRAINT "chk_reviews_carry_over_source" CHECK (
          ("carried_over" = false) OR ("carried_over" = true AND "source_review_id" IS NOT NULL)
        )
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_reviews_value_latest"
      ON "reviews" ("extracted_value_id", "created_at" DESC, "id" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "reviews"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "extracted_values"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "extraction_runs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "extraction_jobs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "document_files"`);
    await queryRunner.query(`ALTER TABLE "documents" DROP CONSTRAINT IF EXISTS "fk_documents_current_version"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "document_versions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "documents"`);
  }
}
