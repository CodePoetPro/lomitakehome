import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  History,
  RotateCcw,
} from 'lucide-react';
import type { CreateReviewRequest, ExtractedValueDto } from '@lomi/shared';
import { formatFieldLabel } from '../lib/format';

interface ValueCardProps {
  item: ExtractedValueDto;
  isSelected: boolean;
  isSubmitting: boolean;
  editTrigger?: number;
  onSelect: () => void;
  onReview: (valueId: string, payload: CreateReviewRequest) => Promise<void>;
}

export function ValueCard({
  item,
  isSelected,
  isSubmitting,
  editTrigger = 0,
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
  const [expanded, setExpanded] = useState(isPending);

  useEffect(() => {
    if (isPending || isSelected) {
      setExpanded(true);
    }
  }, [isPending, isSelected]);

  useEffect(() => {
    if (editTrigger > 0 && isSelected) {
      setExpanded(true);
      setCorrectedValue(item.effectiveValue ?? item.value ?? '');
      setEditing(true);
      setFormError(null);
    }
  }, [editTrigger, isSelected, item.effectiveValue, item.value]);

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
      className={`ledger-row ${isPending ? 'ledger-row-pending' : 'ledger-row-verified'} ${
        isGap ? 'ledger-row-gap' : ''
      } ${isSelected ? 'ledger-row-selected' : ''}`}
      onClick={onSelect}
    >
      <div className="ledger-row-head">
        <div className="ledger-row-identity">
          <h4 className="ledger-field-name">{formatFieldLabel(item.fieldKey)}</h4>
          <span className="ledger-field-type">{item.fieldType}</span>
          {!expanded && item.effectiveValue !== null ? (
            <span className="ledger-inline-value">{item.effectiveValue}</span>
          ) : null}
          {!expanded && item.effectiveValue === null ? (
            <span className="ledger-inline-gap">Gap ({item.gapReason ?? 'not_found'})</span>
          ) : null}
        </div>

        <div className="ledger-badges">
          {isChanged ? <span className="tag tag-changed">Changed</span> : null}
          {isGap ? <span className="tag tag-gap">Gap</span> : null}
          {item.carriedOver ? (
            <span className="tag tag-carried" title="Review carried over from prior version">
              <RotateCcw size={11} />
              Carried over
            </span>
          ) : null}
          <span className={`tag tag-status-${item.reviewStatus}`}>
            {item.reviewStatus === 'pending'
              ? 'Pending'
              : item.reviewStatus === 'approved'
                ? 'Approved'
                : 'Corrected'}
          </span>
          {!isPending ? (
            <button
              type="button"
              className="collapse-btn"
              aria-label={expanded ? 'Collapse field' : 'Expand field'}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((prev) => !prev);
              }}
            >
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div className="ledger-row-content">
          <div className="proof-columns">
            <div className="proof-claim">
              <div className="proof-label">
                {item.reviewStatus === 'corrected' ? 'Corrected value' : 'Extracted value'}
              </div>

              {item.effectiveValue !== null ? (
                <div className="proof-value">{item.effectiveValue}</div>
              ) : (
                <div className="gap-callout">
                  <AlertTriangle size={15} />
                  <div>
                    <div className="gap-callout-title">No verified value extracted</div>
                    <div className="gap-callout-reason">
                      Reason: <code>{item.gapReason ?? 'not_found'}</code>
                    </div>
                    {item.rejectedQuote ? (
                      <div className="gap-callout-rejected">
                        Rejected quote (absent from document text): &ldquo;{item.rejectedQuote}&rdquo;
                      </div>
                    ) : null}
                  </div>
                </div>
              )}

              {item.reviewStatus === 'corrected' && item.value !== null ? (
                <div className="raw-origin">
                  Original LLM value: <span>{item.value}</span>
                </div>
              ) : null}

              {item.latestReview?.note ? (
                <div className="reviewer-note">Note: {item.latestReview.note}</div>
              ) : null}
            </div>

            <div className="proof-evidence">
              <div className="proof-label">Verbatim quote</div>
              {item.evidenceQuote ? (
                <blockquote className="proof-quote">{item.evidenceQuote}</blockquote>
              ) : (
                <p className="proof-quote-empty">No verbatim passage in document text.</p>
              )}
            </div>
          </div>

          {isChanged && item.previousValue ? (
            <div className="diff-strip">
              <span className="diff-version">v{item.previousValue.versionNumber}</span>
              <span className="diff-old">
                {item.previousValue.effectiveValue ??
                  `Gap (${item.previousValue.gapReason ?? 'none'})`}
              </span>
              <span className="diff-sep">changed to</span>
              <span className="diff-new">
                {item.effectiveValue ?? `Gap (${item.gapReason ?? 'none'})`}
              </span>
              <span className="diff-prior-review">
                {item.previousValue.latestReview
                  ? `Previously ${
                      item.previousValue.latestReview.action === 'correct'
                        ? 'corrected'
                        : 'approved'
                    }${
                      item.previousValue.latestReview.note
                        ? ` ("${item.previousValue.latestReview.note}")`
                        : ''
                    }`
                  : `Unreviewed in v${item.previousValue.versionNumber}`}
              </span>
            </div>
          ) : null}

          <div className="ledger-actions" onClick={(e) => e.stopPropagation()}>
            <div className="ledger-action-group">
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
                className="btn btn-outline btn-sm"
                disabled={isSubmitting}
                onClick={() => {
                  setCorrectedValue(item.effectiveValue ?? item.value ?? '');
                  setEditing((prev) => !prev);
                  setFormError(null);
                }}
              >
                <Edit3 size={13} />
                {editing ? 'Cancel' : isGap ? 'Supply value' : 'Correct'}
              </button>
            </div>

            {item.reviewHistory.length > 0 ? (
              <button
                type="button"
                className="ghost-link"
                onClick={() => setShowHistory((prev) => !prev)}
              >
                <History size={13} />
                {showHistory ? 'Hide history' : `History (${item.reviewHistory.length})`}
              </button>
            ) : null}
          </div>

          {editing ? (
            <form
              className="correction-panel"
              onSubmit={(e) => void handleCorrectSubmit(e)}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="correction-grid">
                <label className="input-group">
                  <span>Corrected value</span>
                  <input
                    type="text"
                    value={correctedValue}
                    onChange={(e) => setCorrectedValue(e.target.value)}
                    placeholder="Enter verified value"
                    autoFocus
                  />
                </label>
                <label className="input-group">
                  <span>Note (optional)</span>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Reason for correction"
                  />
                </label>
              </div>
              {formError ? <p className="field-error">{formError}</p> : null}
              <div className="correction-footer">
                <button type="submit" className="btn btn-primary btn-sm" disabled={isSubmitting}>
                  Save correction
                </button>
              </div>
            </form>
          ) : null}

          {formError && !editing ? <p className="field-error">{formError}</p> : null}

          {showHistory && item.reviewHistory.length > 0 ? (
            <ul className="history-list" onClick={(e) => e.stopPropagation()}>
              {item.reviewHistory.map((rev) => (
                <li key={rev.id}>
                  <span>
                    <strong>{rev.action === 'correct' ? 'Corrected' : 'Approved'}</strong>
                    {rev.correctedValue ? ` to "${rev.correctedValue}"` : ''}
                    {rev.carriedOver ? ' (carried over)' : ''}
                    {rev.note ? ` (${rev.note})` : ''}
                  </span>
                  <span className="history-time">
                    {new Date(rev.createdAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
