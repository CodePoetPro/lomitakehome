import { useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { CreateReviewRequest, DocumentDetailDto } from '@lomi/shared';
import {
  formatDocumentType,
  formatJobStatus,
  isActiveExtractionStatus,
} from '../lib/format';
import { SourceTextPanel } from './SourceTextPanel';
import { ValueCard } from './ValueCard';

interface DocumentDetailProps {
  detail: DocumentDetailDto;
  viewedVersionNumber: number | undefined;
  onSelectVersion: (versionNumber: number | undefined) => void;
  onUploadNewVersion: (file: File) => Promise<void>;
  onRetry: () => Promise<void>;
  onReview: (valueId: string, payload: CreateReviewRequest) => Promise<void>;
  isUploadingVersion: boolean;
  isRetrying: boolean;
  submittingValueId: string | null;
}

export function DocumentDetail({
  detail,
  viewedVersionNumber,
  onSelectVersion,
  onUploadNewVersion,
  onRetry,
  onReview,
  isUploadingVersion,
  isRetrying,
  submittingValueId,
}: DocumentDetailProps) {
  const [selectedValueId, setSelectedValueId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const versionFileInputRef = useRef<HTMLInputElement | null>(null);

  const viewedStatus = detail.viewedVersion.status;
  const isCurrentVersion =
    viewedVersionNumber === undefined ||
    viewedVersionNumber === detail.currentVersionNumber;
  const isExtracting = isActiveExtractionStatus(viewedStatus);

  const activeValue =
    detail.values.find((v) => v.id === selectedValueId) ??
    detail.values.find((v) => v.evidenceStartOffset !== null) ??
    null;

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    try {
      await onUploadNewVersion(file);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Version upload failed');
    } finally {
      if (versionFileInputRef.current) {
        versionFileInputRef.current.value = '';
      }
    }
  }

  return (
    <div className="detail-shell">
      <header className="detail-header">
        <div className="detail-title-block">
          <div className="detail-title-row">
            <h1>{detail.title}</h1>
            <span className="type-badge">{formatDocumentType(detail.type)}</span>
            <span className={`status-pill status-${viewedStatus}`}>
              {isExtracting ? <Loader2 size={12} className="spin" /> : null}
              {formatJobStatus(viewedStatus)}
            </span>
          </div>

          <div className="version-switcher" role="tablist" aria-label="Document versions">
            {detail.versions.map((ver) => {
              const active = ver.versionNumber === detail.viewedVersion.versionNumber;
              return (
                <button
                  key={ver.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`version-tab ${active ? 'version-tab-active' : ''}`}
                  onClick={() =>
                    onSelectVersion(
                      ver.versionNumber === detail.currentVersionNumber
                        ? undefined
                        : ver.versionNumber,
                    )
                  }
                >
                  <span>v{ver.versionNumber}</span>
                  {ver.versionNumber === detail.currentVersionNumber ? (
                    <span className="version-tag">current</span>
                  ) : ver.status === 'superseded' ? (
                    <span className="version-tag version-tag-superseded">superseded</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="detail-header-actions">
          <input
            ref={versionFileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
          />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isUploadingVersion}
            onClick={() => versionFileInputRef.current?.click()}
          >
            {isUploadingVersion ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <Upload size={15} />
            )}
            Upload new version
          </button>

          {isCurrentVersion && detail.status === 'failed' ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isRetrying}
              onClick={() => void onRetry()}
            >
              {isRetrying ? (
                <Loader2 size={15} className="spin" />
              ) : (
                <RefreshCw size={15} />
              )}
              Retry extraction
            </button>
          ) : null}
        </div>
      </header>

      {uploadError ? (
        <div className="alert alert-error">
          <AlertCircle size={16} />
          <span>{uploadError}</span>
        </div>
      ) : null}

      {viewedStatus === 'failed' ? (
        <div className="alert alert-error">
          <AlertCircle size={16} />
          <div>
            <strong>Extraction failed</strong>
            <p className="alert-detail">
              {detail.viewedVersion.lastError ?? 'Unknown extraction error'} (attempts:{' '}
              {detail.viewedVersion.attempts}/{detail.viewedVersion.maxAttempts})
            </p>
          </div>
        </div>
      ) : null}

      {isExtracting ? (
        <div className="alert alert-info">
          <Loader2 size={16} className="spin" />
          <div>
            <strong>
              {viewedStatus === 'queued'
                ? 'Queued for extraction'
                : 'Extracting fields with LLM'}
            </strong>
            <p className="alert-detail">
              Version v{detail.viewedVersion.versionNumber} is processing in the background. This
              view polls automatically until extraction finishes.
            </p>
          </div>
        </div>
      ) : null}

      {detail.progress.total > 0 ? (
        <section className="summary-strip" aria-label="Review progress">
          <div className={`summary-stat ${detail.progress.pending > 0 ? 'summary-stat-attention' : ''}`}>
            <span className="summary-num">{detail.progress.pending}</span>
            <span className="summary-label">Pending</span>
          </div>
          <div className="summary-stat">
            <span className="summary-num">{detail.progress.approved}</span>
            <span className="summary-label">Approved</span>
          </div>
          <div className="summary-stat">
            <span className="summary-num">{detail.progress.corrected}</span>
            <span className="summary-label">Corrected</span>
          </div>
          <div className="summary-stat">
            <span className="summary-num">{detail.progress.carriedOver}</span>
            <span className="summary-label">Carried over</span>
          </div>
          <div className={`summary-stat ${detail.progress.gaps > 0 ? 'summary-stat-gap' : ''}`}>
            <span className="summary-num">{detail.progress.gaps}</span>
            <span className="summary-label">Gaps</span>
          </div>
        </section>
      ) : null}

      <div className="workbench-grid">
        <section className="values-column" aria-label="Extracted fields">
          {detail.values.length === 0 ? (
            <div className="empty-values">
              {isExtracting
                ? 'Waiting for extracted values...'
                : viewedStatus === 'failed'
                  ? 'No extracted values were stored for this failed attempt.'
                  : 'No extracted values available for this version.'}
            </div>
          ) : (
            detail.values.map((item) => (
              <ValueCard
                key={item.id}
                item={item}
                isSelected={activeValue?.id === item.id}
                isSubmitting={submittingValueId === item.id}
                onSelect={() => setSelectedValueId(item.id)}
                onReview={onReview}
              />
            ))
          )}

          {detail.runs.length > 0 ? (
            <details className="runs-details">
              <summary>Extraction runs ({detail.runs.length})</summary>
              <ul className="runs-list">
                {detail.runs.map((run) => (
                  <li key={run.id}>
                    <span>
                      Attempt #{run.attemptNumber} ({run.status}) on <code>{run.modelId}</code>
                    </span>
                    <span className="runs-meta">
                      {run.totalTokens !== null ? `${run.totalTokens} tokens` : ''}
                      {run.costUsd !== null ? `, $${run.costUsd.toFixed(5)}` : ''}
                      {run.durationMs !== null ? `, ${run.durationMs}ms` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>

        <SourceTextPanel
          versionNumber={detail.viewedVersion.versionNumber}
          filename={detail.viewedVersion.originalFilename}
          pageCount={detail.viewedVersion.pageCount}
          parsedText={detail.viewedVersion.parsedText}
          activeValue={activeValue}
        />
      </div>
    </div>
  );
}
