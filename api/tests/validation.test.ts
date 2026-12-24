import { describe, expect, it } from 'vitest';
import { dateSchema, formatDateBR, monthFromDate, parseDate } from '../src/shared/validation.js';

describe('date validation', () => {
  it('accepts Brazilian and ISO dates', () => {
    expect(formatDateBR(parseDate('15/10/2026'))).toBe('15/10/2026');
    expect(formatDateBR(parseDate('2026-10-15'))).toBe('15/10/2026');
  });

  it('rejects nonexistent dates', () => {
    expect(() => dateSchema.parse('31/02/2026')).toThrow();
  });

  it('derives the month in UTC', () => {
    expect(monthFromDate(parseDate('01/12/2027'))).toBe('2027-12');
  });
});
