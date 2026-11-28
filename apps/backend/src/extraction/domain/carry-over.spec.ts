import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PdfParserService } from '../pdf-parser.service.js';
import { computeCarryOverDiff, type BaselineFieldRecord } from './carry-over.js';
import { validateAllEvidence } from './evidence.js';

describe('carry-over diff domain logic', () => {
  const parser = new PdfParserService();

  it('leaves exactly the 2 changed fields pending on the real invoice v1 -> v2 fixture PDFs', async () => {
    const fixturesDir = resolve(process.cwd(), '../../fixtures/documents');
    const v1Parsed = await parser.parse(readFileSync(resolve(fixturesDir, 'invoice-001.pdf')));
    const v2Parsed = await parser.parse(readFileSync(resolve(fixturesDir, 'invoice-001.v2.pdf')));

    const v1Validated = validateAllEvidence('invoice', v1Parsed.parsedText, {
      invoice_number: { value: 'INV-2025-0847', evidence_quote: 'Invoice Number: INV-2025-0847' },
      issue_date: { value: '2025-09-14', evidence_quote: 'Issue Date: 2025-09-14' },
      due_date: { value: '2025-10-14', evidence_quote: 'Due Date: 2025-10-14' },
      vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC' },
      total_amount: { value: '$5,230.29', evidence_quote: 'Total Due: $5,230.29' },
    });

    // Simulate all 5 fields reviewed in v1 (including a human correction on vendor_name).
    const baseline: BaselineFieldRecord[] = v1Validated.fields.map((f, idx) => ({
      id: `v1-val-${idx}`,
      fieldKey: f.fieldKey,
      value: f.value,
      normalizedQuote: f.normalizedQuote,
      gapReason: f.gapReason,
      latestReview:
        f.fieldKey === 'vendor_name'
          ? {
              id: `rev-${idx}`,
              action: 'correct',
              correctedValue: 'Meridian Office Supplies LLC',
              note: 'Normalized casing',
            }
          : {
              id: `rev-${idx}`,
              action: 'approve',
              correctedValue: null,
              note: null,
            },
    }));

    const v2Validated = validateAllEvidence('invoice', v2Parsed.parsedText, {
      invoice_number: { value: 'INV-2025-0847', evidence_quote: 'Invoice Number: INV-2025-0847' },
      issue_date: { value: '2025-09-14', evidence_quote: 'Issue Date: 2025-09-14' },
      due_date: { value: '2025-11-13', evidence_quote: 'Due Date: 2025-11-13' },
      vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC' },
      total_amount: { value: '$6,126.45', evidence_quote: 'Total Due: $6,126.45' },
    });

    const decisions = computeCarryOverDiff(v2Validated.fields, baseline);

    const pendingKeys = decisions
      .filter((d) => d.carryOverReview === null)
      .map((d) => d.field.fieldKey);
    const carriedOverKeys = decisions
      .filter((d) => d.carryOverReview !== null)
      .map((d) => d.field.fieldKey);

    expect(pendingKeys).toEqual(['due_date', 'total_amount']);
    expect(carriedOverKeys).toEqual(['invoice_number', 'issue_date', 'vendor_name']);

    const vendorDecision = decisions.find((d) => d.field.fieldKey === 'vendor_name')!;
    expect(vendorDecision.changeStatus).toBe('unchanged');
    expect(vendorDecision.carryOverReview).toEqual({
      action: 'correct',
      correctedValue: 'Meridian Office Supplies LLC',
      note: 'Normalized casing',
      sourceReviewId: 'rev-3',
    });

    const totalDecision = decisions.find((d) => d.field.fieldKey === 'total_amount')!;
    expect(totalDecision.changeStatus).toBe('changed');
    expect(totalDecision.previousValueId).toBe('v1-val-4');
    expect(totalDecision.carryOverReview).toBeNull();
  });

  it('keeps unchanged fields pending when v1 had no review, and carries over matching reviewed gaps only', () => {
    const newFields = validateAllEvidence(
      'market_report',
      'Reporting Period: Q3 2025\nMarket Area: Eastport-Harborview Submarket',
      {
        report_quarter: { value: 'Q3 2025', evidence_quote: 'Reporting Period: Q3 2025' },
        market_area: { value: 'Eastport-Harborview Submarket', evidence_quote: 'Market Area: Eastport-Harborview Submarket' },
        vacancy_rate: { value: null, gap_reason: 'not_found' },
        average_rent_1br: { value: null, gap_reason: 'not_found' },
        year_over_year_rent_growth: { value: null, gap_reason: 'not_found' },
        median_household_income: { value: null, gap_reason: 'not_mentioned' },
      },
    ).fields;

    const baseline: BaselineFieldRecord[] = [
      {
        id: 'b-quarter',
        fieldKey: 'report_quarter',
        value: 'Q3 2025',
        normalizedQuote: 'Reporting Period: Q3 2025',
        gapReason: null,
        latestReview: null, // Unreviewed in v1
      },
      {
        id: 'b-income',
        fieldKey: 'median_household_income',
        value: null,
        normalizedQuote: null,
        gapReason: 'not_mentioned',
        latestReview: {
          id: 'rev-gap',
          action: 'approve',
          correctedValue: null,
          note: 'Confirmed absent in source PDF',
        },
      },
    ];

    const decisions = computeCarryOverDiff(newFields, baseline);

    const quarter = decisions.find((d) => d.field.fieldKey === 'report_quarter')!;
    expect(quarter.changeStatus).toBe('unchanged');
    expect(quarter.carryOverReview).toBeNull();

    const income = decisions.find((d) => d.field.fieldKey === 'median_household_income')!;
    expect(income.changeStatus).toBe('unchanged');
    expect(income.carryOverReview).toEqual({
      action: 'approve',
      correctedValue: null,
      note: 'Confirmed absent in source PDF',
      sourceReviewId: 'rev-gap',
    });
  });
});
