import { useEffect, useRef } from 'react';
import { FileText } from 'lucide-react';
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

  return (
    <section className="source-panel" aria-label="Source document text">
      <div className="source-panel-header">
        <div className="source-panel-title-group">
          <FileText size={15} />
          <h3>Source text (v{versionNumber})</h3>
        </div>
        <span className="source-panel-meta">
          {filename}
          {pageCount ? ` (${pageCount} ${pageCount === 1 ? 'page' : 'pages'})` : ''}
        </span>
      </div>

      {activeValue && segments?.hasMatch ? (
        <div className="source-highlight-banner">
          Highlighting evidence for <strong>{formatFieldLabel(activeValue.fieldKey)}</strong>
        </div>
      ) : (
        <div className="source-highlight-banner source-highlight-banner-muted">
          Click any extracted field quote to locate it in this version&apos;s text.
        </div>
      )}

      <div className="source-text-body">
        {!parsedText ? (
          <p className="source-empty">Parsed text will appear once extraction begins.</p>
        ) : segments?.hasMatch ? (
          <pre className="source-pre">
            {segments.before}
            <mark ref={markRef} className="evidence-mark">
              {segments.match}
            </mark>
            {segments.after}
          </pre>
        ) : (
          <pre className="source-pre">{parsedText}</pre>
        )}
      </div>
    </section>
  );
}
