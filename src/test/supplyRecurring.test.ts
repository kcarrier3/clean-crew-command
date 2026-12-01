import { describe, it, expect } from 'vitest';
import { recurringDates } from '@/lib/supplyDeliveries';

describe('recurringDates', () => {
  it('single date when not repeating', () => expect(recurringDates('2026-12-07', 'none', '2027-01-01')).toEqual(['2026-12-07']));
  it('weekly through end date', () => expect(recurringDates('2026-12-07', 'weekly', '2026-12-28')).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']));
  it('every two weeks', () => expect(recurringDates('2026-12-07', 'biweekly', '2027-01-04')).toEqual(['2026-12-07', '2026-12-21', '2027-01-04']));
  it('monthly skips short months', () => expect(recurringDates('2027-01-31', 'monthly', '2027-04-30')).toEqual(['2027-01-31', '2027-03-31']));
  it('caps at one year', () => expect(recurringDates('2026-12-07', 'weekly', '2030-01-01').length).toBe(53));
});
