import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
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

type FilterMode = 'all' | 'pending' | 'gaps' | 'carried';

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
  const [selectedValueId, setSelectedValueId] = useState<string | null>(
    detail.values[0]?.id ?? null,
  );
  const [filter, setFilter] = useState<FilterMode>('all');
  const [editTrigger, setEditTrigger] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const versionFileInputRef = useRef<HTMLInputElement | null>(null);

  const viewedStatus = detail.viewedVersion.status;
  const isCurrentVersion =
    viewedVersionNumber === undefined ||
    viewedVersionNumber === detail.currentVersionNumber;
  const isExtracting = isActiveExtractionStatus(viewedStatus);

  const visibleValues = useMemo(() => {
    switch (filter) {
      case 'pending':
        return detail.values.filter((v) => v.reviewStatus === 'pending');
      case 'gaps':
        return detail.values.filter((v) => v.value === null);
      case 'carried':
        return detail.values.filter((v) => v.carriedOver);
      default:
        return detail.values;
    }
  }, [detail.values, filter]);

  const pendingValues = useMemo(
    () => visibleValues.filter((v) => v.reviewStatus === 'pending'),
    [visibleValues],
  );
  const reviewedValues = useMemo(
    () => visibleValues.filter((v) => v.reviewStatus !== 'pending'),
    [visibleValues],
  );

  const activeValue =
    visibleValues.find((v) => v.id === selectedValueId) ??
    detail.values.find((v) => v.id === selectedValueId) ??
    visibleValues[0] ??
    null;

  // Keyboard triage: j/k navigate fields, a approves selected field, c opens correction input.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (visibleValues.length === 0) return;

      const currentIdx = activeValue
        ? visibleValues.findIndex((v) => v.id === activeValue.id)
        : -1;

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = visibleValues[(currentIdx + 1) % visibleValues.length];
        if (next) setSelectedValueId(next.id);
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev =
          visibleValues[(currentIdx - 1 + visibleValues.length) % visibleValues.length];
        if (prev) setSelectedValueId(prev.id);
      } else if (e.key === 'a' && activeValue && submittingValueId === null) {
        e.preventDefault();
        void onReview(activeValue.id, { action: 'approve' });
      } else if (e.key === 'c' && activeValue) {
        e.preventDefault();
        setSelectedValueId(activeValue.id);
        setEditTrigger((n) => n + 1);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeValue, onReview, submittingValueId, visibleValues]);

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

  const { total, pending, approved, corrected, carriedOver, gaps } = detail.progress;
  const approvedPct = total > 0 ? (approved / total) * 100 : 0;
  const correctedPct = total > 0 ? (corrected / total) * 100 : 0;

  return (
    <div className="desk-container">
      <div className="desk-ledger-pane">
        <header className="doc-header">
          <div className="doc-header-main">
            <div className="doc-title-line">
              <h1>{detail.title}</h1>
              <span className="doc-kind-pill">{formatDocumentType(detail.type)}</span>
              <span className={`state-chip state-${viewedStatus}`}>
                {isExtracting ? <Loader2 size={11} className="spin" /> : null}
                {formatJobStatus(viewedStatus)}
              </span>
            </div>

            <div className="doc-header-controls">
              <div className="version-tabs" role="tablist" aria-label="Document versions">
                {detail.versions.map((ver) => {
                  const isActive = ver.versionNumber === detail.viewedVersion.versionNumber;
                  return (
                    <button
                      key={ver.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`ver-tab ${isActive ? 'ver-tab-active' : ''}`}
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
                        <span className="ver-flag">current</span>
                      ) : ver.status === 'superseded' ? (
                        <span className="ver-flag ver-flag-superseded">superseded</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="doc-action-buttons">
                <input
                  ref={versionFileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  onChange={(e) => void handleFileChange(e.target.files?.[0])}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={isUploadingVersion}
                  onClick={() => versionFileInputRef.current?.click()}
                >
                  {isUploadingVersion ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  Upload new version
                </button>

                {isCurrentVersion && detail.status === 'failed' ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isRetrying}
                    onClick={() => void onRetry()}
                  >
                    {isRetrying ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <RefreshCw size={14} />
                    )}
                    Retry extraction
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {total > 0 ? (
            <div className="progress-ribbon" aria-label="Review progress">
              <div className="progress-ribbon-top">
                <div className="attention-headline">
                  {pending > 0 ? (
                    <>
                      <span className="attention-dot" aria-hidden="true" />
                      <strong>
                        {pending} {pending === 1 ? 'field needs' : 'fields need'} review
                      </strong>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={15} className="icon-complete" />
                      <strong>All {total} fields verified</strong>
                    </>
                  )}
                </div>

                <div className="progress-legend">
                  <span>{approved} approved</span>
                  <span>{corrected} corrected</span>
                  {carriedOver > 0 ? <span>{carriedOver} carried over</span> : null}
                  {gaps > 0 ? <span className="legend-gap">{gaps} {gaps === 1 ? 'gap' : 'gaps'}</span> : null}
                </div>
              </div>

              <div className="meter-track meter-track-lg" aria-hidden="true">
                <span className="meter-seg meter-approved" style={{ width: `${approvedPct}%` }} />
                <span className="meter-seg meter-corrected" style={{ width: `${correctedPct}%` }} />
              </div>

              <div className="filter-bar">
                <div className="filter-pills" role="group" aria-label="Filter fields">
                  <button
                    type="button"
                    className={`filter-pill ${filter === 'all' ? 'filter-pill-active' : ''}`}
                    onClick={() => setFilter('all')}
                  >
                    All ({total})
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${filter === 'pending' ? 'filter-pill-active' : ''}`}
                    onClick={() => setFilter('pending')}
                  >
                    Pending ({pending})
                  </button>
                  {gaps > 0 ? (
                    <button
                      type="button"
                      className={`filter-pill ${filter === 'gaps' ? 'filter-pill-active' : ''}`}
                      onClick={() => setFilter('gaps')}
                    >
                      Gaps ({gaps})
                    </button>
                  ) : null}
                  {carriedOver > 0 ? (
                    <button
                      type="button"
                      className={`filter-pill ${filter === 'carried' ? 'filter-pill-active' : ''}`}
                      onClick={() => setFilter('carried')}
                    >
                      Carried over ({carriedOver})
                    </button>
                  ) : null}
                </div>

                <span className="kbd-hint" aria-hidden="true">
                  <kbd>j</kbd>/<kbd>k</kbd> move <kbd>a</kbd> approve <kbd>c</kbd> correct
                </span>
              </div>
            </div>
          ) : null}
        </header>

        {uploadError ? (
          <div className="banner banner-error">
            <AlertCircle size={15} />
            <span>{uploadError}</span>
          </div>
        ) : null}

        {viewedStatus === 'failed' ? (
          <div className="banner banner-error">
            <AlertCircle size={15} />
            <div>
              <strong>Extraction failed</strong>
              <p className="banner-sub">
                {detail.viewedVersion.lastError ?? 'Unknown extraction error'} (attempts{' '}
                {detail.viewedVersion.attempts}/{detail.viewedVersion.maxAttempts})
              </p>
            </div>
          </div>
        ) : null}

        {isExtracting ? (
          <div className="banner banner-info">
            <Loader2 size={15} className="spin" />
            <div>
              <strong>
                {viewedStatus === 'queued'
                  ? 'Queued for extraction'
                  : 'Extracting fields with LLM'}
              </strong>
              <p className="banner-sub">
                Version v{detail.viewedVersion.versionNumber} is running in the worker. This desk
                polls automatically until complete.
              </p>
            </div>
          </div>
        ) : null}

        <div className="ledger-scroll">
          {detail.values.length === 0 ? (
            <div className="ledger-empty">
              {isExtracting
                ? 'Waiting for extracted fields...'
                : viewedStatus === 'failed'
                  ? 'No extracted values were stored for this failed run.'
                  : 'No extracted values recorded for this version.'}
            </div>
          ) : visibleValues.length === 0 ? (
            <div className="ledger-empty">No fields match this filter.</div>
          ) : (
            <>
              {pendingValues.length > 0 ? (
                <section className="ledger-group" aria-label="Needs review">
                  <div className="ledger-group-title">
                    Needs review ({pendingValues.length})
                  </div>
                  <div className="ledger-sheet">
                    {pendingValues.map((item) => (
                      <ValueCard
                        key={item.id}
                        item={item}
                        isSelected={activeValue?.id === item.id}
                        isSubmitting={submittingValueId === item.id}
                        editTrigger={editTrigger}
                        onSelect={() => setSelectedValueId(item.id)}
                        onReview={onReview}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {reviewedValues.length > 0 ? (
                <section className="ledger-group" aria-label="Verified fields">
                  <div className="ledger-group-title">
                    Verified ({reviewedValues.length})
                  </div>
                  <div className="ledger-sheet ledger-sheet-quiet">
                    {reviewedValues.map((item) => (
                      <ValueCard
                        key={item.id}
                        item={item}
                        isSelected={activeValue?.id === item.id}
                        isSubmitting={submittingValueId === item.id}
                        editTrigger={editTrigger}
                        onSelect={() => setSelectedValueId(item.id)}
                        onReview={onReview}
                      />
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          )}

          {detail.runs.length > 0 ? (
            <details className="runs-drawer">
              <summary>Extraction audit log ({detail.runs.length})</summary>
              <ul className="runs-table">
                {detail.runs.map((run) => (
                  <li key={run.id}>
                    <span>
                      Attempt #{run.attemptNumber} ({run.status}) on <code>{run.modelId}</code>
                    </span>
                    <span className="runs-stats">
                      {run.totalTokens !== null ? `${run.totalTokens} tokens` : ''}
                      {run.costUsd !== null ? `, $${run.costUsd.toFixed(5)}` : ''}
                      {run.durationMs !== null ? `, ${run.durationMs}ms` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </div>

      <SourceTextPanel
        versionNumber={detail.viewedVersion.versionNumber}
        filename={detail.viewedVersion.originalFilename}
        pageCount={detail.viewedVersion.pageCount}
        parsedText={detail.viewedVersion.parsedText}
        activeValue={activeValue}
      />
    </div>
  );
}
