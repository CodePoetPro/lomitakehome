import { useEffect, useRef, useState } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import type { ExtractedValueDto } from '@lomi/shared';
import { formatFieldLabel, splitTextForHighlight } from '../lib/format';

interface SourceTextPanelProps {
  versionNumber: number;
  filename: string;
  pageCount: number | null;
  parsedText: string | null;
  activeValue: ExtractedValueDto | null;
}

export function SourceTextPanel({
  versionNumber,
  filename,
  pageCount,
  parsedText,
  activeValue,
}: SourceTextPanelProps) {
  const markRef = useRef<HTMLElement | null>(null);
  const [copied, setCopied] = useState(false);

  const segments = parsedText
    ? splitTextForHighlight(
        parsedText,
        activeValue?.evidenceStartOffset ?? null,
        activeValue?.evidenceEndOffset ?? null,
      )
    : null;

  useEffect(() => {
    if (segments?.hasMatch && markRef.current) {
      markRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeValue?.id, segments?.hasMatch]);

  async function handleCopy() {
    if (!parsedText) return;
    try {
      await navigator.clipboard.writeText(parsedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts.
    }
  }

  return (
    <section className="paper-pane" aria-label="Source document text">
      <div className="paper-toolbar">
        <div className="paper-file-info">
          <FileText size={14} />
          <span className="paper-filename">{filename}</span>
          <span className="paper-meta">
            v{versionNumber}
            {pageCount ? `, ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : ''}
          </span>
        </div>

        {parsedText ? (
          <button type="button" className="copy-btn" onClick={() => void handleCopy()}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy text'}
          </button>
        ) : null}
      </div>

      <div className={`paper-focus-bar ${segments?.hasMatch ? 'paper-focus-active' : ''}`}>
        {activeValue && segments?.hasMatch ? (
          <span>
            Evidence located for <strong>{formatFieldLabel(activeValue.fieldKey)}</strong>
          </span>
        ) : activeValue && activeValue.value === null ? (
          <span>
            <strong>{formatFieldLabel(activeValue.fieldKey)}</strong> has no verified passage in
            this version.
          </span>
        ) : (
          <span>Select a field on the left to highlight its source passage.</span>
        )}
      </div>

      <div className="paper-scroll">
        <div className="paper-sheet">
          {!parsedText ? (
            <p className="paper-empty">
              Parsed text appears here as soon as the worker reads the PDF.
            </p>
          ) : segments?.hasMatch ? (
            <pre className="paper-pre">
              {segments.before}
              <mark key={activeValue?.id} ref={markRef} className="proof-highlight">
                {segments.match}
              </mark>
              {segments.after}
            </pre>
          ) : (
            <pre className="paper-pre">{parsedText}</pre>
          )}
        </div>
      </div>
    </section>
  );
}
