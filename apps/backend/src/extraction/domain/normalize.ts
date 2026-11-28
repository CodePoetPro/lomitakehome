const LIGATURE_MAP: Record<string, string> = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'ft',
  '\uFB06': 'st',
};

const CHAR_REPLACEMENTS: Record<string, string> = {
  ...LIGATURE_MAP,
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u201F': '"',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2212': '-',
  '\u00A0': ' ',
  '\u2007': ' ',
  '\u202F': ' ',
};

const ZERO_WIDTH_REGEX = /[\u200B-\u200D\uFEFF]/g;

function normalizeChar(ch: string): string {
  if (ch in CHAR_REPLACEMENTS) {
    return CHAR_REPLACEMENTS[ch];
  }
  return ch;
}

/**
 * Produces readable, line-preserving normalized text for storage on DocumentVersion.parsedText
 * and display in the review UI. Normalizes ligatures, smart quotes, dashes, non-breaking spaces,
 * and collapses repeated horizontal spaces within each line.
 */
export function normalizeParsedText(raw: string): string {
  const unified = raw
    .replace(/\r\n?/g, '\n')
    .replace(ZERO_WIDTH_REGEX, '')
    .split('')
    .map(normalizeChar)
    .join('');

  return unified
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
    .filter((line, idx, arr) => {
      // Collapse runs of more than one blank line into at most one blank line.
      if (line.length > 0) return true;
      return idx > 0 && idx < arr.length - 1 && arr[idx - 1].length > 0;
    })
    .join('\n')
    .trim();
}

/**
 * Produces single-space-collapsed normalized text for exact-substring evidence validation
 * and carry-over comparison.
 */
export function normalizeForMatching(input: string): string {
  return normalizeWithOffsetMap(input).normalizedText;
}

export interface IndexedNormalizedText {
  parsedText: string;
  normalizedText: string;
  /** Maps each character index in normalizedText to its starting index in parsedText. */
  offsetMap: number[];
}

/**
 * Normalizes text for exact-substring matching while retaining a 1:1 character index map
 * back to the original parsedText so matched evidence quotes can be highlighted accurately
 * even across PDF line wraps or collapsed whitespace.
 */
export function normalizeWithOffsetMap(parsedText: string): IndexedNormalizedText {
  const outChars: string[] = [];
  const offsetMap: number[] = [];
  let inWhitespace = true; // Trim leading whitespace.

  for (let i = 0; i < parsedText.length; i += 1) {
    const rawChar = parsedText[i];
    if (ZERO_WIDTH_REGEX.test(rawChar)) {
      ZERO_WIDTH_REGEX.lastIndex = 0;
      continue;
    }

    const mapped = normalizeChar(rawChar);
    for (let j = 0; j < mapped.length; j += 1) {
      const ch = mapped[j];
      if (/\s/.test(ch)) {
        if (!inWhitespace) {
          outChars.push(' ');
          offsetMap.push(i);
          inWhitespace = true;
        }
      } else {
        outChars.push(ch);
        offsetMap.push(i);
        inWhitespace = false;
      }
    }
  }

  // Trim trailing space if present.
  while (outChars.length > 0 && outChars[outChars.length - 1] === ' ') {
    outChars.pop();
    offsetMap.pop();
  }

  return {
    parsedText,
    normalizedText: outChars.join(''),
    offsetMap,
  };
}
