import { useState, type FormEvent } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import type { DocumentType } from '@lomi/shared';

interface UploadModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (params: { type: DocumentType; title?: string; file: File }) => Promise<void>;
}

export function UploadModal({
  isOpen,
  isSubmitting,
  onClose,
  onSubmit,
}: UploadModalProps) {
  const [type, setType] = useState<DocumentType>('invoice');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Select a PDF file to upload.');
      return;
    }
    setError(null);
    try {
      await onSubmit({ type, title: title.trim() || undefined, file });
      setTitle('');
      setFile(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="upload-title">
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="upload-title">Upload PDF document</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close modal"
            onClick={onClose}
            disabled={isSubmitting}
          >
            <X size={18} />
          </button>
        </div>

        <form className="modal-form" onSubmit={(e) => void handleSubmit(e)}>
          <label className="field-label">
            <span>Document type</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DocumentType)}
              disabled={isSubmitting}
            >
              <option value="invoice">Invoice</option>
              <option value="lease">Lease</option>
              <option value="market_report">Market report</option>
            </select>
          </label>

          <label className="field-label">
            <span>Title (optional)</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Defaults to PDF filename"
              disabled={isSubmitting}
            />
          </label>

          <label className="field-label">
            <span>PDF file</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              disabled={isSubmitting}
            />
          </label>

          {error ? <p className="form-error">{error}</p> : null}

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
              Upload and extract
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
