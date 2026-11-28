import { describe, expect, it } from 'vitest';
import {
  formatFieldLabel,
  isActiveExtractionStatus,
  splitTextForHighlight,
} from './format';

describe('web UI format and highlight helpers', () => {
  it('polls only while queued or extracting', () => {
    expect(isActiveExtractionStatus('queued')).toBe(true);
    expect(isActiveExtractionStatus('extracting')).toBe(true);
    expect(isActiveExtractionStatus('extracted')).toBe(false);
    expect(isActiveExtractionStatus('failed')).toBe(false);
    expect(isActiveExtractionStatus('superseded')).toBe(false);
  });

  it('formats snake_case field keys cleanly', () => {
    expect(formatFieldLabel('average_rent_1br')).toBe('Average rent 1BR');
    expect(formatFieldLabel('total_amount')).toBe('Total amount');
  });

  it('splits parsed document text at exact highlight offsets', () => {
    const text = 'Issue Date: 2025-09-14\nDue Date: 2025-10-14\nTotal Due: $5,230.29';
    const seg = splitTextForHighlight(text, 23, 43);
    expect(seg.hasMatch).toBe(true);
    expect(seg.match).toBe('Due Date: 2025-10-14');
    expect(seg.before + seg.match + seg.after).toBe(text);
  });
});
