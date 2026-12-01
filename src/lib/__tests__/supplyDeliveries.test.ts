import { describe, it, expect } from 'vitest';
import { accountDeliveryStatus, buildChecklist, completionOutcome, validateItemResult } from '../supplyDeliveries';
import { DEFAULT_COURT_SETTINGS } from '../inYourCourt';

const items = [
  { id: 'c1', category: 'cleaning' as const, active: true, min_qty: 2, unit: 'gal' },
  { id: 'p1', category: 'consumable' as const, active: true, min_qty: 4, unit: 'case' },
  { id: 'p2', category: 'consumable' as const, active: false, min_qty: 1, unit: 'case' },
];
const both = { active: true, supplies_cleaning_provided: true, supplies_consumables_provided: true };
const cleaningOnly = { active: true, supplies_cleaning_provided: true, supplies_consumables_provided: false };

describe('supply deliveries', () => {
  it('unset responsibility is setup required, customer-supplied is excluded', () => {
    expect(accountDeliveryStatus({ active: true, supplies_cleaning_provided: null, supplies_consumables_provided: null })).toBe('setup');
    expect(accountDeliveryStatus({ active: true, supplies_cleaning_provided: false, supplies_consumables_provided: false })).toBe('none');
    expect(accountDeliveryStatus({ ...both, active: false })).toBe('none');
    expect(accountDeliveryStatus(cleaningOnly)).toBe('eligible');
  });
  it('consumables flag on puts active consumables on the checklist', () => {
    expect(buildChecklist(both, items, 'full').map((i) => i.id)).toEqual(['c1', 'p1']);
  });
  it('cleaning-only accounts never get consumables, even if saved on the profile', () => {
    expect(buildChecklist(cleaningOnly, items, 'full').map((i) => i.id)).toEqual(['c1']);
    expect(buildChecklist(cleaningOnly, items, 'consumable')).toEqual([]);
  });
  it('specific-item scope only includes chosen items', () => {
    expect(buildChecklist(both, items, 'items', ['p1']).map((i) => i.id)).toEqual(['p1']);
  });
  it('empty stops and unmarked items cannot complete', () => {
    expect(completionOutcome([]).ok).toBe(false);
    expect(completionOutcome([{ result: 'ok' }, { result: null }]).ok).toBe(false);
  });
  it('a shortage completes with exceptions', () => {
    expect(completionOutcome([{ result: 'ok' }, { result: 'short', remaining_qty: 1, shortage_reason: 'truck out' }])).toEqual({ ok: true, status: 'completed_exceptions' });
    expect(completionOutcome([{ result: 'ok' }])).toEqual({ ok: true, status: 'completed' });
  });
  it('a shortage needs quantity left and a reason', () => {
    expect(validateItemResult({ result: 'short', remaining_qty: null, shortage_reason: 'x' })).not.toBeNull();
    expect(validateItemResult({ result: 'short', remaining_qty: 0, shortage_reason: '' })).not.toBeNull();
    expect(validateItemResult({ result: 'short', remaining_qty: 0, shortage_reason: 'out' })).toBeNull();
  });
  it('delivery exceptions go to Supply Management by default', () => {
    expect(DEFAULT_COURT_SETTINGS.deliveries.titles).toEqual(['Supply Management']);
  });
});
