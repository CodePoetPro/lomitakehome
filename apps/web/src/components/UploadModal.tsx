import { useState, type DragEvent, type FormEvent } from 'react';
import { FileUp, Loader2, Upload, X } from 'lucide-react';
import type { DocumentType } from '@lomi/shared';

interface UploadModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (params: { type: DocumentType; title?: string; file: File }) => Promise<void>;
}

const DOC_TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: 'invoice', label: 'Invoice' },
  { value: 'lease', label: 'Lease' },
  { value: 'market_report', label: 'Market report' },
];

export function UploadModal({
  isOpen,
  isSubmitting,
  onClose,
  onSubmit,
}: UploadModalProps) {
  const [type, setType] = useState<DocumentType>('invoice');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      setError(null);
    }
  }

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
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-title"
      onClick={() => !isSubmitting && onClose()}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="upload-title">Upload PDF document</h2>
            <p className="modal-subtitle">
              Extraction runs asynchronously in the worker queue.
            </p>
          </div>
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
          <div className="input-group">
            <span>Document type</span>
            <div className="type-segment" role="radiogroup" aria-label="Document type">
              {DOC_TYPES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={type === option.value}
                  className={`segment-btn ${type === option.value ? 'segment-btn-active' : ''}`}
                  onClick={() => setType(option.value)}
                  disabled={isSubmitting}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <label className="input-group">
            <span>Title (optional)</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Defaults to the PDF filename"
              disabled={isSubmitting}
            />
          </label>

          <label
            className={`dropzone ${dragOver ? 'dropzone-active' : ''} ${
              file ? 'dropzone-filled' : ''
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError(null);
              }}
              disabled={isSubmitting}
            />
            <FileUp size={20} />
            {file ? (
              <div className="dropzone-text">
                <strong>{file.name}</strong>
                <span>{(file.size / 1024).toFixed(1)} KB (click to change)</span>
              </div>
            ) : (
              <div className="dropzone-text">
                <strong>Choose a PDF or drop it here</strong>
                <span>Text-layer PDFs up to 20 MB</span>
              </div>
            )}
          </label>

          {error ? <p className="field-error">{error}</p> : null}

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-outline"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              Upload and extract
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
