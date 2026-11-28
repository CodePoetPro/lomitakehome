import { AlertCircle, CheckCircle2, Clock, FileText, Loader2 } from 'lucide-react';
import type { DocumentListItemDto } from '@lomi/shared';
import { formatDocumentType, formatJobStatus, isActiveExtractionStatus } from '../lib/format';

interface DocumentListProps {
  documents: DocumentListItemDto[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  isLoading: boolean;
}

export function DocumentList({
  documents,
  selectedId,
  onSelect,
  isLoading,
}: DocumentListProps) {
  const pendingDocs = documents.filter(
    (d) => d.status === 'extracted' && d.progress.pending > 0,
  ).length;

  return (
    <aside className="queue-rail" aria-label="Document queue">
      <div className="queue-header">
        <div className="queue-heading-row">
          <h2 className="queue-title">Documents</h2>
          <span className="queue-count">{documents.length}</span>
        </div>
        <p className="queue-summary">
          {pendingDocs > 0
            ? `${pendingDocs} waiting for review`
            : documents.length > 0
              ? 'Queue up to date'
              : 'No uploads yet'}
        </p>
      </div>

      {isLoading ? (
        <div className="queue-empty">
          <Loader2 size={16} className="spin" />
          <span>Loading queue...</span>
        </div>
      ) : documents.length === 0 ? (
        <div className="queue-empty">
          <FileText size={18} />
          <span>Upload a PDF to start extracting values.</span>
        </div>
      ) : (
        <ul className="queue-list">
          {documents.map((doc) => {
            const isSelected = doc.id === selectedId;
            const { total, pending, approved, corrected, carriedOver, gaps } = doc.progress;
            const active = isActiveExtractionStatus(doc.status);
            const approvedPct = total > 0 ? (approved / total) * 100 : 0;
            const correctedPct = total > 0 ? (corrected / total) * 100 : 0;

            return (
              <li key={doc.id}>
                <button
                  type="button"
                  className={`queue-item ${isSelected ? 'queue-item-selected' : ''} ${
                    doc.status === 'extracted' && pending > 0 ? 'queue-item-needs-review' : ''
                  }`}
                  onClick={() => onSelect(doc.id)}
                >
                  <div className="queue-item-top">
                    <span className="queue-item-title">{doc.title}</span>
                    <span className="queue-version">v{doc.currentVersionNumber}</span>
                  </div>

                  <div className="queue-item-sub">
                    <span className="queue-type">{formatDocumentType(doc.type)}</span>
                    <span className={`state-chip state-${doc.status}`}>
                      {active ? (
                        <Loader2 size={11} className="spin" />
                      ) : doc.status === 'failed' ? (
                        <AlertCircle size={11} />
                      ) : doc.status === 'extracted' ? (
                        <CheckCircle2 size={11} />
                      ) : (
                        <Clock size={11} />
                      )}
                      {formatJobStatus(doc.status)}
                    </span>
                  </div>

                  {doc.status === 'extracted' && total > 0 ? (
                    <div className="queue-meter">
                      <div className="meter-track" aria-hidden="true">
                        <span
                          className="meter-seg meter-approved"
                          style={{ width: `${approvedPct}%` }}
                        />
                        <span
                          className="meter-seg meter-corrected"
                          style={{ width: `${correctedPct}%` }}
                        />
                      </div>
                      <div className="queue-meter-labels">
                        {pending > 0 ? (
                          <span className="label-attention">
                            {pending} to review
                          </span>
                        ) : (
                          <span className="label-complete">Verified ({total}/{total})</span>
                        )}
                        <span className="label-secondary">
                          {carriedOver > 0 ? `${carriedOver} carried` : ''}
                          {carriedOver > 0 && gaps > 0 ? ', ' : ''}
                          {gaps > 0 ? `${gaps} gap` : ''}
                        </span>
                      </div>
                    </div>
                  ) : doc.status === 'failed' ? (
                    <p className="queue-item-error">{doc.lastError ?? 'Extraction failed'}</p>
                  ) : (
                    <p className="queue-item-note">Extraction in progress...</p>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
