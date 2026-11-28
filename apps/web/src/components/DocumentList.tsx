import { AlertCircle, CheckCircle2, Clock, Loader2, Upload } from 'lucide-react';
import type { DocumentListItemDto } from '@lomi/shared';
import { formatDocumentType, formatJobStatus, isActiveExtractionStatus } from '../lib/format';

interface DocumentListProps {
  documents: DocumentListItemDto[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenUpload: () => void;
  isLoading: boolean;
}

export function DocumentList({
  documents,
  selectedId,
  onSelect,
  onOpenUpload,
  isLoading,
}: DocumentListProps) {
  return (
    <aside className="sidebar" aria-label="Documents">
      <div className="sidebar-header">
        <div>
          <h2 className="sidebar-title">Documents</h2>
          <p className="sidebar-subtitle">
            {documents.length} {documents.length === 1 ? 'document' : 'documents'}
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpenUpload}>
          <Upload size={14} />
          Upload PDF
        </button>
      </div>

      {isLoading ? (
        <div className="sidebar-empty">
          <Loader2 size={18} className="spin" />
          <span>Loading documents...</span>
        </div>
      ) : documents.length === 0 ? (
        <div className="sidebar-empty">
          <p>No documents yet. Upload a PDF to start extraction.</p>
        </div>
      ) : (
        <ul className="doc-list">
          {documents.map((doc) => {
            const isSelected = doc.id === selectedId;
            const { total, pending, approved, corrected, carriedOver, gaps } = doc.progress;
            const reviewed = approved + corrected;
            const pct = total > 0 ? Math.round((reviewed / total) * 100) : 0;
            const active = isActiveExtractionStatus(doc.status);

            return (
              <li key={doc.id}>
                <button
                  type="button"
                  className={`doc-row ${isSelected ? 'doc-row-selected' : ''}`}
                  onClick={() => onSelect(doc.id)}
                >
                  <div className="doc-row-top">
                    <span className="doc-row-title">{doc.title}</span>
                    <span className="version-pill">v{doc.currentVersionNumber}</span>
                  </div>

                  <div className="doc-row-meta">
                    <span className="type-label">{formatDocumentType(doc.type)}</span>
                    <span className={`status-pill status-${doc.status}`}>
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
                    <div className="doc-row-progress">
                      <div className="progress-track" aria-hidden="true">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="doc-row-counts">
                        {pending > 0 ? (
                          <span className="count-attention">{pending} pending</span>
                        ) : (
                          <span className="count-done">All {total} reviewed</span>
                        )}
                        <span className="count-muted">
                          {reviewed}/{total}
                          {carriedOver > 0 ? `, ${carriedOver} carried` : ''}
                          {gaps > 0 ? `, ${gaps} gap` : ''}
                        </span>
                      </div>
                    </div>
                  ) : doc.status === 'failed' ? (
                    <p className="doc-row-error">{doc.lastError ?? 'Extraction failed'}</p>
                  ) : (
                    <p className="doc-row-hint">Waiting for extraction worker...</p>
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
