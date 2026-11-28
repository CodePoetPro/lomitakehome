import {
  normalizeForMatching,
  normalizeParsedText,
  normalizeWithOffsetMap,
} from './normalize.js';

describe('normalize domain functions', () => {
  it('normalizes ligatures, smart quotes, dashes, and repeated spaces while keeping line breaks', () => {
    const raw =
      '  O\uFB03ce   \u201CSupplies\u201D \u2014 \u2018Net\u00A030\u2019 \r\n\r\n\r\n  \uFB01nal  \uFB02oor  ';
    const parsed = normalizeParsedText(raw);
    expect(parsed).toBe('Office "Supplies" - \'Net 30\'\n\nfinal floor');
  });

  it('collapses newlines and tabs into single spaces for matching', () => {
    const input = 'twenty-four (24)\nmonths,\tcommencing   on\nMarch 1, 2025';
    expect(normalizeForMatching(input)).toBe('twenty-four (24) months, commencing on March 1, 2025');
  });

  it('maps normalized match spans back to exact character offsets in parsedText across line breaks', () => {
    const parsedText = [
      '2. TERM. The initial term of this Lease shall be twenty-four (24)',
      'months, commencing on March 1, 2025 and ending on February 28, 2027,',
    ].join('\n');

    const indexed = normalizeWithOffsetMap(parsedText);
    const needle = normalizeForMatching('twenty-four (24) months');
    const normIdx = indexed.normalizedText.indexOf(needle);
    expect(normIdx).toBeGreaterThan(-1);

    const start = indexed.offsetMap[normIdx];
    const end = indexed.offsetMap[normIdx + needle.length - 1] + 1;
    expect(parsedText.slice(start, end)).toBe('twenty-four (24)\nmonths');
  });
});
