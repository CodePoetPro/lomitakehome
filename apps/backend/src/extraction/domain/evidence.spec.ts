import { validateAllEvidence } from './evidence.js';
import { normalizeParsedText } from './normalize.js';

const SAMPLE_INVOICE_TEXT = normalizeParsedText(`
MERIDIAN OFFICE SUPPLIES LLC
Invoice Number: INV-2025-0847
Issue Date: 2025-09-14
Due Date: 2025-10-14
                                              Total Due:      $5,230.29
`);

const SAMPLE_LEASE_TEXT = normalizeParsedText(`
1. PARTIES. This Lease Agreement is entered into between Harborview
Residential LP ("Landlord") and Dana Okafor ("Tenant").
2. TERM. The initial term of this Lease shall be twenty-four (24)
months, commencing on March 1, 2025 and ending on February 28, 2027,
3. RENT. Tenant shall pay Landlord monthly rent of $2,350.00
4. SECURITY DEPOSIT. deposit with Landlord the sum of $3,525.00 as a security deposit
`);

describe('evidence validator', () => {
  it('accepts verbatim quotes and records exact offsets', () => {
    const { fields } = validateAllEvidence('invoice', SAMPLE_INVOICE_TEXT, {
      invoice_number: { value: 'INV-2025-0847', evidence_quote: 'Invoice Number: INV-2025-0847' },
      issue_date: { value: '2025-09-14', evidence_quote: 'Issue Date: 2025-09-14' },
      due_date: { value: '2025-10-14', evidence_quote: 'Due Date: 2025-10-14' },
      vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC' },
      total_amount: { value: '$5,230.29', evidence_quote: 'Total Due: $5,230.29' },
    });

    const due = fields.find((f) => f.fieldKey === 'due_date')!;
    expect(due.value).toBe('2025-10-14');
    expect(due.gapReason).toBeNull();
    expect(due.rejectedQuote).toBeNull();
    expect(
      SAMPLE_INVOICE_TEXT.slice(due.evidenceStartOffset!, due.evidenceEndOffset!),
    ).toBe('Due Date: 2025-10-14');
  });

  it('accepts whitespace-shifted and cross-line quotes when normalized substring matches verbatim', () => {
    const { fields } = validateAllEvidence('lease', SAMPLE_LEASE_TEXT, {
      tenant_name: { value: 'Dana Okafor', evidence_quote: 'Dana   Okafor ("Tenant")' },
      monthly_rent: { value: '$2,350.00', evidence_quote: 'monthly rent of $2,350.00' },
      security_deposit: { value: '$3,525.00', evidence_quote: 'sum of $3,525.00 as a security deposit' },
      lease_start: { value: '2025-03-01', evidence_quote: 'commencing on March 1, 2025' },
      term_months: { value: '24', evidence_quote: 'twenty-four (24) months' },
    });

    const term = fields.find((f) => f.fieldKey === 'term_months')!;
    expect(term.value).toBe('24');
    expect(term.gapReason).toBeNull();
    expect(term.normalizedQuote).toBe('twenty-four (24) months');
    expect(
      SAMPLE_LEASE_TEXT.slice(term.evidenceStartOffset!, term.evidenceEndOffset!),
    ).toBe('twenty-four (24)\nmonths');
  });

  it('rejects hallucinated quotes, drops the value, and keeps rejectedQuote with evidence_not_found', () => {
    const { fields } = validateAllEvidence('invoice', SAMPLE_INVOICE_TEXT, {
      invoice_number: { value: 'INV-2025-0847', evidence_quote: 'Invoice Number: INV-2025-0847' },
      issue_date: { value: '2025-09-14', evidence_quote: 'Issue Date: 2025-09-14' },
      due_date: { value: '2025-12-31', evidence_quote: 'Due Date: 2025-12-31' },
      vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC' },
      total_amount: { value: '$9,999.00', evidence_quote: 'Grand Total Payable: $9,999.00' },
    });

    const due = fields.find((f) => f.fieldKey === 'due_date')!;
    expect(due.value).toBeNull();
    expect(due.evidenceQuote).toBeNull();
    expect(due.normalizedQuote).toBeNull();
    expect(due.gapReason).toBe('evidence_not_found');
    expect(due.rejectedQuote).toBe('Due Date: 2025-12-31');

    const total = fields.find((f) => f.fieldKey === 'total_amount')!;
    expect(total.value).toBeNull();
    expect(total.gapReason).toBe('evidence_not_found');
    expect(total.rejectedQuote).toBe('Grand Total Payable: $9,999.00');
  });

  it('preserves LLM-reported gaps without treating them as hallucinated quotes', () => {
    const { fields } = validateAllEvidence('market_report', 'Reporting Period: Q3 2025', {
      report_quarter: { value: 'Q3 2025', evidence_quote: 'Reporting Period: Q3 2025' },
      market_area: { value: null, gap_reason: 'not_found' },
      vacancy_rate: { value: null, gap_reason: 'not_found' },
      average_rent_1br: { value: null, gap_reason: 'not_found' },
      year_over_year_rent_growth: { value: null, gap_reason: 'not_found' },
      median_household_income: {
        value: null,
        gap_reason: 'Median household income is not mentioned in the report',
      },
    });

    const income = fields.find((f) => f.fieldKey === 'median_household_income')!;
    expect(income.value).toBeNull();
    expect(income.gapReason).toBe('Median household income is not mentioned in the report');
    expect(income.rejectedQuote).toBeNull();
  });
});
