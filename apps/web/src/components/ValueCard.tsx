import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Edit3,
  History,
  Quote,
  RotateCcw,
} from 'lucide-react';
import type { CreateReviewRequest, ExtractedValueDto } from '@lomi/shared';
import { formatFieldLabel } from '../lib/format';

interface ValueCardProps {
  item: ExtractedValueDto;
  isSelected: boolean;
  isSubmitting: boolean;
  onSelect: () => void;
  onReview: (valueId: string, payload: CreateReviewRequest) => Promise<void>;
}

export function ValueCard({
  item,
  isSelected,
  isSubmitting,
  onSelect,
  onReview,
}: ValueCardProps) {
  const [editing, setEditing] = useState(false);
  const [correctedValue, setCorrectedValue] = useState(
    item.effectiveValue ?? item.value ?? '',
  );
  const [note, setNote] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isGap = item.value === null;
  const isPending = item.reviewStatus === 'pending';
  const isChanged = item.changeStatus === 'changed' && item.previousValue !== null;

  async function handleApprove() {
    setFormError(null);
    try {
      await onReview(item.id, { action: 'approve' });
      setEditing(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to approve');
    }
  }

  async function handleCorrectSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = correctedValue.trim();
    if (!trimmed) {
      setFormError('Enter a corrected value before saving.');
      return;
    }
    setFormError(null);
    try {
      await onReview(item.id, {
        action: 'correct',
        correctedValue: trimmed,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setEditing(false);
      setNote('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save correction');
    }
  }

  return (
    <article
      className={`value-card ${isPending ? 'value-card-pending' : ''} ${
        isGap ? 'value-card-gap' : ''
      } ${isSelected ? 'value-card-selected' : ''}`}
      onClick={onSelect}
    >
      <div className="value-card-header">
        <div className="value-card-title-row">
          <h4 className="value-field-name">{formatFieldLabel(item.fieldKey)}</h4>
          <span className="field-type-chip">{item.fieldType}</span>
        </div>

        <div className="value-badges">
          {isChanged ? <span className="badge badge-changed">Changed</span> : null}
          {isGap ? <span className="badge badge-gap">Gap</span> : null}
          {item.carriedOver ? (
            <span className="badge badge-carried" title="Review carried over from prior version">
              <RotateCcw size={11} />
              Carried over
            </span>
          ) : null}
          <span className={`badge badge-review-${item.reviewStatus}`}>
            {item.reviewStatus === 'pending'
              ? 'Pending review'
              : item.reviewStatus === 'approved'
                ? 'Approved'
                : 'Corrected'}
          </span>
        </div>
      </div>

      <div className="value-body-grid">
        <div className="value-main">
          <div className="value-display-label">
            {item.reviewStatus === 'corrected' ? 'Effective value' : 'Extracted value'}
          </div>

          {item.effectiveValue !== null ? (
            <div className="value-effective">{item.effectiveValue}</div>
          ) : (
            <div className="gap-box">
              <AlertTriangle size={15} />
              <div>
                <div className="gap-title">No verified value extracted</div>
                <div className="gap-reason">
                  Reason: <code>{item.gapReason ?? 'not_found'}</code>
                </div>
                {item.rejectedQuote ? (
                  <div className="gap-rejected">
                    Rejected quote (not found in document text): &ldquo;{item.rejectedQuote}&rdquo;
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {item.reviewStatus === 'corrected' && item.value !== null ? (
            <div className="raw-extracted-note">
              Raw LLM extraction: <span>{item.value}</span>
            </div>
          ) : null}

          {item.latestReview?.note ? (
            <div className="review-note-display">
              Note: {item.latestReview.note}
            </div>
          ) : null}
        </div>

        <div className="value-evidence">
          <div className="value-display-label">
            <Quote size={12} />
            Source quote
          </div>
          {item.evidenceQuote ? (
            <blockquote className="evidence-quote">{item.evidenceQuote}</blockquote>
          ) : (
            <p className="evidence-missing">No verbatim evidence passage available.</p>
          )}
        </div>
      </div>

      {isChanged && item.previousValue ? (
        <div className="previous-diff-box">
          <div className="previous-diff-heading">
            Previous (v{item.previousValue.versionNumber})
          </div>
          <div className="previous-diff-row">
            <span className="previous-val">
              {item.previousValue.effectiveValue ?? `Gap (${item.previousValue.gapReason ?? 'none'})`}
            </span>
            <ArrowRight size={14} />
            <span className="current-val">
              {item.effectiveValue ?? `Gap (${item.gapReason ?? 'none'})`}
            </span>
            {item.previousValue.latestReview ? (
              <span className="previous-review-tag">
                Prior review: {item.previousValue.latestReview.action === 'correct' ? 'Corrected' : 'Approved'}
                {item.previousValue.latestReview.note
                  ? ` ("${item.previousValue.latestReview.note}")`
                  : ''}
              </span>
            ) : (
              <span className="previous-review-tag">Unreviewed in v{item.previousValue.versionNumber}</span>
            )}
          </div>
        </div>
      ) : null}

      <div className="value-actions-bar" onClick={(e) => e.stopPropagation()}>
        <div className="value-action-buttons">
          <button
            type="button"
            className="btn btn-approve btn-sm"
            disabled={isSubmitting}
            onClick={() => void handleApprove()}
          >
            <Check size={14} />
            {item.reviewStatus === 'approved' && !item.carriedOver
              ? 'Re-approve'
              : isGap
                ? 'Confirm gap'
                : 'Approve'}
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isSubmitting}
            onClick={() => {
              setCorrectedValue(item.effectiveValue ?? item.value ?? '');
              setEditing((prev) => !prev);
              setFormError(null);
            }}
          >
            <Edit3 size={14} />
            {editing ? 'Cancel' : isGap ? 'Supply value' : 'Correct'}
          </button>
        </div>

        {item.reviewHistory.length > 0 ? (
          <button
            type="button"
            className="btn-link"
            onClick={() => setShowHistory((prev) => !prev)}
          >
            <History size={13} />
            {showHistory
              ? 'Hide history'
              : `History (${item.reviewHistory.length})`}
          </button>
        ) : null}
      </div>

      {editing ? (
        <form
          className="correction-form"
          onSubmit={(e) => void handleCorrectSubmit(e)}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="correction-inputs">
            <label className="field-label">
              <span>Corrected value</span>
              <input
                type="text"
                value={correctedValue}
                onChange={(e) => setCorrectedValue(e.target.value)}
                placeholder="Enter verified value"
                autoFocus
              />
            </label>
            <label className="field-label">
              <span>Note (optional)</span>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Why this value was corrected"
              />
            </label>
          </div>
          {formError ? <p className="form-error">{formError}</p> : null}
          <div className="correction-submit-row">
            <button type="submit" className="btn btn-primary btn-sm" disabled={isSubmitting}>
              Save correction
            </button>
          </div>
        </form>
      ) : null}

      {formError && !editing ? <p className="form-error">{formError}</p> : null}

      {showHistory && item.reviewHistory.length > 0 ? (
        <ul className="review-history-list" onClick={(e) => e.stopPropagation()}>
          {item.reviewHistory.map((rev) => (
            <li key={rev.id}>
              <strong>{rev.action === 'correct' ? 'Corrected' : 'Approved'}</strong>
              {rev.correctedValue ? ` to "${rev.correctedValue}"` : ''}
              {rev.carriedOver ? ' (carried over)' : ''}
              {rev.note ? ` (${rev.note})` : ''}
              <span className="history-date">
                {new Date(rev.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
