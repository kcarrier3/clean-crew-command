// Supply delivery rules. The database (supply_build_stop_items, complete_supply_delivery_stop)
// is authoritative; these helpers mirror it for the UI and for tests.

export type SupplyFlag = 'unset' | 'yes' | 'no';
export type SupplyCategory = 'cleaning' | 'consumable';
export type StopScope = 'full' | 'cleaning' | 'consumable' | 'items';

export const toSupplyFlag = (v: boolean | null | undefined): SupplyFlag => (v === true ? 'yes' : v === false ? 'no' : 'unset');
export const fromSupplyFlag = (f: SupplyFlag): boolean | null => (f === 'yes' ? true : f === 'no' ? false : null);

export interface AccountFlags { active: boolean; supplies_cleaning_provided: boolean | null; supplies_consumables_provided: boolean | null }

/** 'eligible' = we supply something; 'setup' = responsibility not set yet; 'none' = customer supplies everything or inactive. */
export function accountDeliveryStatus(a: AccountFlags): 'eligible' | 'setup' | 'none' {
  if (!a.active) return 'none';
  if (a.supplies_cleaning_provided === true || a.supplies_consumables_provided === true) return 'eligible';
  if (a.supplies_cleaning_provided == null || a.supplies_consumables_provided == null) return 'setup';
  return 'none';
}

export function categoryAllowed(a: AccountFlags, c: SupplyCategory): boolean {
  return c === 'cleaning' ? a.supplies_cleaning_provided === true : a.supplies_consumables_provided === true;
}

export interface ProfileItem { id: string; category: SupplyCategory; active: boolean; min_qty: number; unit: string }

/** Items a stop's checklist snapshot gets. Mirrors public.supply_build_stop_items. */
export function buildChecklist<T extends ProfileItem>(a: AccountFlags, items: T[], scope: StopScope, scopeItemIds: string[] = []): T[] {
  return items.filter((i) =>
    i.active && categoryAllowed(a, i.category) &&
    (scope === 'full' || (scope === 'items' ? scopeItemIds.includes(i.id) : i.category === scope)));
}

export interface StopItemResult { result: 'ok' | 'short' | null; remaining_qty?: number | null; shortage_reason?: string | null }

export function validateItemResult(r: StopItemResult): string | null {
  if (r.result === 'short') {
    if (r.remaining_qty == null || Number.isNaN(r.remaining_qty) || r.remaining_qty < 0) return 'Enter how many are left on site.';
    if (!r.shortage_reason?.trim()) return 'Enter a reason for the shortage.';
  }
  return null;
}

/** Mirrors complete_supply_delivery_stop: blocks empty stops and unaddressed items. */
export function completionOutcome(items: StopItemResult[]): { ok: false; error: string } | { ok: true; status: 'completed' | 'completed_exceptions' } {
  if (items.length === 0) return { ok: false, error: 'This stop has no checklist items.' };
  const open = items.filter((i) => !i.result).length;
  if (open > 0) return { ok: false, error: `Every item must be marked before completing (${open} left).` };
  return { ok: true, status: items.some((i) => i.result === 'short') ? 'completed_exceptions' : 'completed' };
}

export const STATUS_LABEL: Record<string, string> = {
  scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed',
  completed_exceptions: 'Completed with exceptions', cancelled: 'Cancelled',
};
export const SCOPE_LABEL: Record<StopScope, string> = { full: 'Full restock', cleaning: 'Cleaning supplies only', consumable: 'Consumables only', items: 'Specific items' };

export type RepeatEvery = 'none' | 'weekly' | 'biweekly' | 'monthly';
export const REPEAT_LABEL: Record<RepeatEvery, string> = {
  none: 'Does not repeat', weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month (same date)',
};
export const MAX_REPEAT_DAYS = 366;

/** Dates (YYYY-MM-DD) from start through until, inclusive, capped at one year. Monthly skips months without that day. */
export function recurringDates(start: string, repeat: RepeatEvery, until?: string): string[] {
  if (repeat === 'none' || !until) return [start];
  const [y, m, d] = start.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d);
  const end = Math.min(Date.UTC(...(until.split('-').map(Number).map((v, i) => (i === 1 ? v - 1 : v)) as [number, number, number])), base + MAX_REPEAT_DAYS * 864e5);
  const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
  const out: string[] = [];
  for (let i = 0; ; i++) {
    let t: number;
    if (repeat === 'monthly') {
      const dt = new Date(Date.UTC(y, m - 1 + i, d));
      if (dt.getUTCDate() !== d) { if (dt.getTime() > end) break; continue; }
      t = dt.getTime();
    } else t = base + i * (repeat === 'weekly' ? 7 : 14) * 864e5;
    if (t > end) break;
    out.push(fmt(t));
  }
  return out;
}
