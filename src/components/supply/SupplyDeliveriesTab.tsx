import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ArrowDown, ArrowUp, ChevronDown, Copy, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { accountDeliveryStatus, categoryAllowed, recurringDates, REPEAT_LABEL, type RepeatEvery, SCOPE_LABEL, STATUS_LABEL, type StopScope, type SupplyCategory } from '@/lib/supplyDeliveries';
import DeliveryStopDetail from './DeliveryStopDetail';

const db = supabase as any;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

interface Account { id: string; name: string; active: boolean; supplies_cleaning_provided: boolean | null; supplies_consumables_provided: boolean | null }

function useBase() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [profiles, setProfiles] = useState<Map<string, any>>(new Map());
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const reload = useCallback(async () => {
    const [{ data: a }, { data: p }, { data: e }] = await Promise.all([
      db.from('job_sites').select('id, name, active, supplies_cleaning_provided, supplies_consumables_provided').eq('active', true).order('name'),
      db.from('supply_stock_profiles').select('*'),
      db.from('profiles').select('id, first_name, last_name').eq('active', true).order('first_name'),
    ]);
    setAccounts(a || []);
    setProfiles(new Map((p || []).map((x: any) => [x.job_site_id, x])));
    setPeople((e || []).map((x: any) => ({ id: x.id, name: `${x.first_name || ''} ${x.last_name || ''}`.trim() })));
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { accounts, profiles, people, reload };
}

export default function SupplyDeliveriesTab() {
  const base = useBase();
  const names = useMemo(() => new Map(base.people.map((p) => [p.id, p.name])), [base.people]);
  const [tab, setTab] = useState('schedule');
  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <TabsList className="grid grid-cols-4 w-full md:w-auto md:inline-grid">
        <TabsTrigger value="schedule">Schedule</TabsTrigger>
        <TabsTrigger value="profiles">Profiles</TabsTrigger>
        <TabsTrigger value="exceptions">Exceptions</TabsTrigger>
        <TabsTrigger value="history">History</TabsTrigger>
      </TabsList>
      <TabsContent value="schedule"><ScheduleView {...base} names={names} /></TabsContent>
      <TabsContent value="profiles"><ProfilesView {...base} /></TabsContent>
      <TabsContent value="exceptions"><StopList mode="exceptions" names={names} /></TabsContent>
      <TabsContent value="history"><StopList mode="history" names={names} /></TabsContent>
    </Tabs>
  );
}

/* ---------------- Profiles ---------------- */
function ProfilesView({ accounts, profiles, reload }: ReturnType<typeof useBase>) {
  const { toast } = useToast();
  const [sel, setSel] = useState<string>('');
  const [catalog, setCatalog] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [prof, setProf] = useState({ storage_instructions: '', frequency: '', active: true });
  const [add, setAdd] = useState({ item_id: '', category: 'cleaning' as SupplyCategory, min_qty: '', unit: '' });
  const [copyFrom, setCopyFrom] = useState('');
  const account = accounts.find((a) => a.id === sel);

  useEffect(() => { db.from('supply_items').select('id, name, unit').eq('active', true).order('name').then(({ data }: any) => setCatalog(data || [])); }, []);
  const loadItems = useCallback(async () => {
    if (!sel) return;
    const { data } = await db.from('supply_profile_items').select('*, supply_items(name)').eq('job_site_id', sel).order('sort_order');
    setItems(data || []);
    const p = profiles.get(sel);
    setProf({ storage_instructions: p?.storage_instructions || '', frequency: p?.frequency || '', active: p ? p.active : true });
  }, [sel, profiles]);
  useEffect(() => { loadItems(); }, [loadItems]);

  const err = (e: any) => e && toast({ title: 'Could not save', description: e.message, variant: 'destructive' });
  const saveProfile = async () => {
    const { error } = await db.from('supply_stock_profiles').upsert({ job_site_id: sel, storage_instructions: prof.storage_instructions || null, frequency: prof.frequency || null, active: prof.active });
    if (error) return err(error);
    toast({ title: 'Profile saved' }); reload();
  };
  const ensureProfile = async () => { if (!profiles.has(sel)) { await db.from('supply_stock_profiles').upsert({ job_site_id: sel }); reload(); } };
  const addItem = async () => {
    const q = Number(add.min_qty);
    if (!add.item_id || !(q > 0) || !add.unit.trim()) return toast({ title: 'Pick a product, a minimum above 0 and a unit', variant: 'destructive' });
    await ensureProfile();
    const { error } = await db.from('supply_profile_items').insert({ job_site_id: sel, item_id: add.item_id, category: add.category, min_qty: q, unit: add.unit.trim(), sort_order: items.length });
    if (error) return err(error);
    setAdd({ item_id: '', category: add.category, min_qty: '', unit: '' }); loadItems();
  };
  const updateItem = async (id: string, patch: any) => {
    if ('min_qty' in patch && !(Number(patch.min_qty) > 0)) return toast({ title: 'Minimum must be above 0', variant: 'destructive' });
    const { error } = await db.from('supply_profile_items').update(patch).eq('id', id);
    err(error); loadItems();
  };
  const removeItem = async (id: string) => { const { error } = await db.from('supply_profile_items').delete().eq('id', id); err(error); loadItems(); };
  const copyProfile = async () => {
    if (!copyFrom || !account) return;
    const { data: src } = await db.from('supply_profile_items').select('item_id, category, min_qty, unit, sort_order').eq('job_site_id', copyFrom).eq('active', true);
    const have = new Set(items.map((i) => i.item_id));
    const rows = (src || []).filter((r: any) => !have.has(r.item_id) && categoryAllowed(account, r.category)).map((r: any) => ({ ...r, job_site_id: sel }));
    await ensureProfile();
    if (rows.length) { const { error } = await db.from('supply_profile_items').insert(rows); if (error) return err(error); }
    toast({ title: `Copied ${rows.length} item(s)`, description: 'Items outside this account’s supply responsibility were skipped.' });
    loadItems();
  };

  const statusBadge = (a: Account) => {
    const s = accountDeliveryStatus(a);
    const p = profiles.get(a.id);
    if (s === 'setup') return <Badge variant="outline">Setup required</Badge>;
    if (s === 'none') return <Badge variant="secondary">Customer supplies</Badge>;
    if (p && !p.active) return <Badge variant="secondary">Inactive</Badge>;
    return <Badge>{p ? 'Profile' : 'No profile'}</Badge>;
  };

  const row = (i: any) => (
    <div key={i.id} className="flex flex-wrap items-center gap-2 border-b py-2">
      <span className="flex-1 min-w-[8rem] text-sm">{i.supply_items?.name}</span>
      <Input type="number" min="0" step="any" className="w-20" defaultValue={i.min_qty} onBlur={(e) => Number(e.target.value) !== Number(i.min_qty) && updateItem(i.id, { min_qty: Number(e.target.value) })} aria-label="Minimum" />
      <Input className="w-24" defaultValue={i.unit} onBlur={(e) => e.target.value.trim() && e.target.value !== i.unit && updateItem(i.id, { unit: e.target.value.trim() })} aria-label="Unit" />
      <Switch checked={i.active} onCheckedChange={(v) => updateItem(i.id, { active: v })} aria-label="Active" />
      <Button size="icon" variant="ghost" onClick={() => removeItem(i.id)} aria-label="Remove"><Trash2 className="h-4 w-4" /></Button>
    </div>
  );
  const cleaning = items.filter((i) => i.category === 'cleaning');
  const consumables = items.filter((i) => i.category === 'consumable');

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Accounts</CardTitle></CardHeader>
        <CardContent className="max-h-[32rem] overflow-y-auto space-y-1 p-2">
          {accounts.map((a) => (
            <button key={a.id} onClick={() => setSel(a.id)} className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted ${sel === a.id ? 'bg-muted' : ''}`}>
              <span className="truncate">{a.name}</span>{statusBadge(a)}
            </button>
          ))}
        </CardContent>
      </Card>
      {!account ? <p className="text-sm text-muted-foreground">Pick an account to set up its stocking profile.</p> : (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">{account.name}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {accountDeliveryStatus(account) !== 'eligible' && (
              <p className="rounded-md border p-2 text-sm text-muted-foreground">
                {accountDeliveryStatus(account) === 'setup' ? 'Setup required: supply responsibility is not set on this account. Set it under Accounts → Edit.' : 'This account’s customer provides its own supplies. Change it under Accounts → Edit.'}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><Label>Storage instructions</Label><Textarea value={prof.storage_instructions} onChange={(e) => setProf({ ...prof, storage_instructions: e.target.value })} placeholder="Where supplies are kept, access codes, etc." /></div>
              <div><Label>Frequency (optional)</Label><Input value={prof.frequency} onChange={(e) => setProf({ ...prof, frequency: e.target.value })} placeholder="e.g. Weekly, Mondays" /></div>
              <div className="flex items-end gap-2"><Switch checked={prof.active} onCheckedChange={(v) => setProf({ ...prof, active: v })} /><Label>Profile active</Label></div>
            </div>
            <Button size="sm" onClick={saveProfile}>Save profile</Button>

            <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
              <div className="min-w-[10rem] flex-1"><Label>Product</Label>
                <Select value={add.item_id} onValueChange={(v) => setAdd({ ...add, item_id: v, unit: add.unit || catalog.find((c) => c.id === v)?.unit || '' })}>
                  <SelectTrigger><SelectValue placeholder="From the item catalog" /></SelectTrigger>
                  <SelectContent>{catalog.filter((c) => !items.some((i) => i.item_id === c.id)).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select></div>
              <div><Label>Category</Label>
                <Select value={add.category} onValueChange={(v) => setAdd({ ...add, category: v as SupplyCategory })}>
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cleaning" disabled={account.supplies_cleaning_provided !== true}>Cleaning supplies</SelectItem>
                    <SelectItem value="consumable" disabled={account.supplies_consumables_provided !== true}>Consumables</SelectItem>
                  </SelectContent>
                </Select></div>
              <div><Label>Minimum</Label><Input type="number" min="0" step="any" className="w-20" value={add.min_qty} onChange={(e) => setAdd({ ...add, min_qty: e.target.value })} /></div>
              <div><Label>Unit</Label><Input className="w-24" value={add.unit} onChange={(e) => setAdd({ ...add, unit: e.target.value })} /></div>
              <Button size="sm" onClick={addItem} disabled={!categoryAllowed(account, add.category)}>Add</Button>
            </div>

            <div>
              <div className="text-sm font-medium">Cleaning supplies {account.supplies_cleaning_provided !== true && <span className="text-muted-foreground">(not provided — left off checklists)</span>}</div>
              {cleaning.length ? cleaning.map(row) : <p className="text-sm text-muted-foreground">None yet.</p>}
            </div>
            {account.supplies_consumables_provided === true ? (
              <Collapsible defaultOpen>
                <CollapsibleTrigger className="flex items-center gap-1 text-sm font-medium">Consumables ({consumables.length}) <ChevronDown className="h-4 w-4" /></CollapsibleTrigger>
                <CollapsibleContent>{consumables.length ? consumables.map(row) : <p className="text-sm text-muted-foreground">None yet.</p>}</CollapsibleContent>
              </Collapsible>
            ) : consumables.length > 0 && (
              <p className="text-xs text-muted-foreground">{consumables.length} consumable item(s) saved but hidden because this account doesn’t get company consumables.</p>
            )}

            <div className="flex flex-wrap items-end gap-2 border-t pt-3">
              <div className="min-w-[12rem] flex-1"><Label>Copy items from another account</Label>
                <Select value={copyFrom} onValueChange={setCopyFrom}>
                  <SelectTrigger><SelectValue placeholder="Choose account" /></SelectTrigger>
                  <SelectContent>{accounts.filter((a) => a.id !== sel && profiles.has(a.id)).map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
                </Select></div>
              <Button size="sm" variant="outline" onClick={copyProfile} disabled={!copyFrom}><Copy className="mr-1 h-4 w-4" />Copy</Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/* ---------------- Schedule ---------------- */
function ScheduleView({ accounts, profiles, people, names }: ReturnType<typeof useBase> & { names: Map<string, string> }) {
  const { toast } = useToast();
  const [date, setDate] = useState(today());
  const [emp, setEmp] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [scope, setScope] = useState<StopScope>('full');
  const [repeat, setRepeat] = useState<RepeatEvery>('none');
  const [until, setUntil] = useState('');
  const [forever, setForever] = useState(false);
  const [scopeItems, setScopeItems] = useState<string[]>([]);
  const [profileItems, setProfileItems] = useState<any[]>([]);
  const [stops, setStops] = useState<any[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const eligible = accounts.filter((a) => accountDeliveryStatus(a) === 'eligible' && profiles.get(a.id)?.active !== false);

  const load = useCallback(async () => {
    const { data } = await db.from('supply_delivery_stops').select('*, supply_delivery_stop_items(result)').eq('delivery_date', date).neq('status', 'cancelled').order('employee_id').order('stop_order');
    setStops(data || []);
  }, [date]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (scope !== 'items' || picked.length !== 1) { setProfileItems([]); return; }
    db.from('supply_profile_items').select('id, category, supply_items(name)').eq('job_site_id', picked[0]).eq('active', true).then(({ data }: any) => setProfileItems(data || []));
  }, [scope, picked]);

  const schedule = async () => {
    if (!emp || !picked.length) return toast({ title: 'Pick an employee and at least one account', variant: 'destructive' });
    if (scope === 'items' && (picked.length !== 1 || !scopeItems.length)) return toast({ title: 'Specific items need one account and at least one item', variant: 'destructive' });
    if (repeat !== 'none' && forever) {
      const { data: ser, error: se } = await db.from('supply_delivery_series').insert({ employee_id: emp, job_site_ids: picked, scope, scope_item_ids: scope === 'items' ? scopeItems : [], repeat_every: repeat, start_date: date }).select('id').single();
      if (se) return toast({ title: 'Could not schedule', description: se.message, variant: 'destructive' });
      const { data: n, error: xe } = await db.rpc('supply_extend_series', { _series_id: ser.id });
      if (xe) return toast({ title: 'Could not schedule', description: xe.message, variant: 'destructive' });
      toast({ title: `Repeating delivery set up with no end date`, description: `${n} stop(s) created for the next 8 weeks; more are added automatically.` });
      setPicked([]); setScopeItems([]); load(); return;
    }
    if (repeat !== 'none' && (!until || until < date)) return toast({ title: 'Pick an end date on or after the first delivery', variant: 'destructive' });
    const dates = recurringDates(date, repeat, until);
    const series_id = repeat === 'none' ? null : crypto.randomUUID();
    const { data: existing } = await db.from('supply_delivery_stops').select('delivery_date').eq('employee_id', emp).in('delivery_date', dates).neq('status', 'cancelled');
    const count = new Map<string, number>();
    (existing || []).forEach((r: any) => count.set(r.delivery_date, (count.get(r.delivery_date) || 0) + 1));
    const rows = dates.flatMap((d) => picked.map((id, i) => ({ job_site_id: id, employee_id: emp, delivery_date: d, stop_order: (count.get(d) || 0) + i, scope, scope_item_ids: scope === 'items' ? scopeItems : [], series_id })));
    const { error } = await db.from('supply_delivery_stops').insert(rows);
    if (error) return toast({ title: 'Could not schedule', description: error.message, variant: 'destructive' });
    toast({ title: `Scheduled ${rows.length} stop(s)${dates.length > 1 ? ` across ${dates.length} dates` : ''}` });
    setPicked([]); setScopeItems([]); load();
  };
  const move = async (s: any, dir: -1 | 1) => {
    const mine = stops.filter((x) => x.employee_id === s.employee_id);
    const i = mine.findIndex((x) => x.id === s.id); const o = mine[i + dir];
    if (!o) return;
    await Promise.all([
      db.from('supply_delivery_stops').update({ stop_order: i + dir }).eq('id', s.id),
      db.from('supply_delivery_stops').update({ stop_order: i }).eq('id', o.id),
    ]);
    load();
  };
  const update = async (id: string, patch: any) => {
    const { error } = await db.from('supply_delivery_stops').update(patch).eq('id', id);
    if (error) toast({ title: 'Could not update', description: error.message, variant: 'destructive' });
    load();
  };

  const byEmp = new Map<string, any[]>();
  stops.forEach((s) => byEmp.set(s.employee_id, [...(byEmp.get(s.employee_id) || []), s]));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Schedule deliveries</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><Label>Employee</Label>
              <Select value={emp} onValueChange={setEmp}><SelectTrigger><SelectValue placeholder="Who delivers" /></SelectTrigger>
                <SelectContent>{people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name || 'Unnamed'}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>What to restock</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as StopScope)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(SCOPE_LABEL) as StopScope[]).map((k) => <SelectItem key={k} value={k}>{SCOPE_LABEL[k]}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Label>Repeat</Label>
              <Select value={repeat} onValueChange={(v) => setRepeat(v as RepeatEvery)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(REPEAT_LABEL) as RepeatEvery[]).map((k) => <SelectItem key={k} value={k}>{REPEAT_LABEL[k]}</SelectItem>)}</SelectContent></Select></div>
            {repeat !== 'none' && <div><Label>Repeat until</Label>
              <Input type="date" min={date} value={until} disabled={forever} onChange={(e) => setUntil(e.target.value)} />
              <label className="mt-1 flex items-center gap-2 text-sm"><Checkbox checked={forever} onCheckedChange={(v) => setForever(!!v)} />Indefinitely (no end date)</label></div>}
            {repeat !== 'none' && forever && <p className="self-end text-sm text-muted-foreground">Stops are kept filled 8 weeks ahead until you cancel the repeat.</p>}
            {repeat !== 'none' && !forever && until >= date && <p className="self-end text-sm text-muted-foreground">{recurringDates(date, repeat, until).length} delivery dates (up to 1 year)</p>}
          </div>
          <div>
            <Label>Accounts ({picked.length} selected)</Label>
            {eligible.length === 0 && <p className="text-sm text-muted-foreground">No accounts are set up for company-provided supplies yet.</p>}
            <div className="mt-1 grid max-h-48 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
              {eligible.map((a) => (
                <label key={a.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={picked.includes(a.id)} onCheckedChange={(v) => setPicked(v ? [...picked, a.id] : picked.filter((x) => x !== a.id))} />
                  <span className="truncate">{a.name}</span>{!profiles.has(a.id) && <Badge variant="outline">No profile</Badge>}
                </label>
              ))}
            </div>
          </div>
          {scope === 'items' && picked.length === 1 && (
            <div className="grid gap-1 rounded-md border p-2 sm:grid-cols-2">
              {profileItems.map((i) => (
                <label key={i.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={scopeItems.includes(i.id)} onCheckedChange={(v) => setScopeItems(v ? [...scopeItems, i.id] : scopeItems.filter((x) => x !== i.id))} />
                  {i.supply_items?.name}
                </label>
              ))}
              {!profileItems.length && <p className="text-sm text-muted-foreground">No profile items for this account.</p>}
            </div>
          )}
          <Button onClick={schedule}>Schedule</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Stops on {date}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {!stops.length && <p className="text-sm text-muted-foreground">No stops scheduled.</p>}
          {[...byEmp.entries()].map(([eid, list]) => (
            <div key={eid} className="space-y-2">
              <div className="text-sm font-medium">{names.get(eid) || 'Employee'} · {list.filter((s) => s.status.startsWith('completed')).length}/{list.length} done</div>
              {list.map((s, idx) => {
                const done = (s.supply_delivery_stop_items || []).filter((i: any) => i.result).length;
                const editable = s.status === 'scheduled' || s.status === 'in_progress';
                return (
                  <div key={s.id} className="rounded-md border p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{idx + 1}. {s.account_name}</span>
                      <Badge variant={s.status === 'completed_exceptions' ? 'destructive' : 'secondary'}>{STATUS_LABEL[s.status]}</Badge>
                      <span className="text-xs text-muted-foreground">{SCOPE_LABEL[s.scope as StopScope]} · {done}/{s.item_count} items</span>
                      {s.needs_review && <Badge variant="outline" title={s.review_reason || ''}>Needs review</Badge>}
                      <div className="ml-auto flex flex-wrap gap-1">
                        {editable && <>
                          <Button size="icon" variant="ghost" onClick={() => move(s, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" onClick={() => move(s, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                        </>}
                        <Button size="sm" variant="outline" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Hide' : 'Details'}</Button>
                      </div>
                    </div>
                    {s.needs_review && s.review_reason && <p className="mt-1 text-xs text-muted-foreground">{s.review_reason}</p>}
                    {open === s.id && (
                      <div className="mt-2 space-y-2 border-t pt-2">
                        {editable && (
                          <div className="flex flex-wrap items-end gap-2">
                            <div><Label className="text-xs">Reschedule to</Label><Input type="date" defaultValue={s.delivery_date} onBlur={(e) => e.target.value && e.target.value !== s.delivery_date && update(s.id, { delivery_date: e.target.value })} /></div>
                            <div><Label className="text-xs">Reassign</Label>
                              <Select value={s.employee_id} onValueChange={(v) => update(s.id, { employee_id: v })}><SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                                <SelectContent>{people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>
                            {s.needs_review && <Button size="sm" variant="outline" onClick={() => update(s.id, { needs_review: false })}>Mark reviewed</Button>}
                            <Button size="sm" variant="ghost" onClick={() => update(s.id, { status: 'cancelled' })}>Cancel stop</Button>
                            {s.series_id && <Button size="sm" variant="ghost" onClick={async () => {
                              if (!confirm(`Stop repeating deliveries to ${s.account_name || 'this account'}? Its later unstarted stops are cancelled; other accounts keep their schedule.`)) return;
                              const { data: ser } = await db.from('supply_delivery_series').select('job_site_ids').eq('id', s.series_id).maybeSingle();
                              if (ser) { const left = (ser.job_site_ids || []).filter((x: string) => x !== s.job_site_id); await db.from('supply_delivery_series').update(left.length ? { job_site_ids: left } : { job_site_ids: left, active: false }).eq('id', s.series_id); }
                              const { error } = await db.from('supply_delivery_stops').update({ status: 'cancelled' }).eq('series_id', s.series_id).eq('job_site_id', s.job_site_id).eq('status', 'scheduled').gte('delivery_date', s.delivery_date);
                              if (error) toast({ title: 'Could not cancel', description: error.message, variant: 'destructive' }); else toast({ title: 'Future repeats cancelled for this account' });
                              load();
                            }}>Stop repeats for this account</Button>}
                          </div>
                        )}
                        <DeliveryStopDetail stopId={s.id} names={names} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

/* ---------------- Exceptions / History ---------------- */
function StopList({ mode, names }: { mode: 'exceptions' | 'history'; names: Map<string, string> }) {
  const { toast } = useToast();
  const [stops, setStops] = useState<any[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    let query = db.from('supply_delivery_stops').select('*').order('delivery_date', { ascending: false }).limit(200);
    query = mode === 'exceptions'
      ? query.or('and(status.eq.completed_exceptions,resolved_at.is.null),and(needs_review.eq.true,status.in.(scheduled,in_progress))')
      : query.in('status', ['completed', 'completed_exceptions', 'cancelled']);
    const { data } = await query;
    setStops(data || []);
  }, [mode]);
  useEffect(() => { load(); }, [load]);
  const resolve = async (s: any) => {
    const patch = s.status === 'completed_exceptions'
      ? { resolved_at: new Date().toISOString(), resolved_by: (await supabase.auth.getUser()).data.user?.id, resolution_note: note || null, needs_review: false }
      : { needs_review: false };
    const { error } = await db.from('supply_delivery_stops').update(patch).eq('id', s.id);
    if (error) return toast({ title: 'Could not resolve', description: error.message, variant: 'destructive' });
    setNote(''); setOpen(null); load();
  };
  const shown = stops.filter((s) => !q || (s.account_name || '').toLowerCase().includes(q.toLowerCase()));
  return (
    <Card>
      <CardContent className="space-y-2 pt-4">
        {mode === 'history' && <Input placeholder="Filter by account" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}
        {!shown.length && <p className="text-sm text-muted-foreground">{mode === 'exceptions' ? 'No open exceptions.' : 'No delivery history yet.'}</p>}
        {shown.map((s) => (
          <div key={s.id} className="rounded-md border p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{s.account_name}</span>
              <span className="text-xs text-muted-foreground">{s.series_id ? 'Repeats · ' : ''}{s.delivery_date} · {names.get(s.employee_id) || 'Employee'}</span>
              <Badge variant={s.status === 'completed_exceptions' ? 'destructive' : 'secondary'}>{STATUS_LABEL[s.status]}</Badge>
              {s.resolved_at && <Badge variant="outline">Resolved</Badge>}
              {s.needs_review && <Badge variant="outline">Needs review</Badge>}
              <Button className="ml-auto" size="sm" variant="outline" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Hide' : 'Details'}</Button>
            </div>
            {s.review_reason && s.needs_review && <p className="mt-1 text-xs text-muted-foreground">{s.review_reason}</p>}
            {open === s.id && (
              <div className="mt-2 space-y-2 border-t pt-2">
                {s.notes && <p className="text-sm"><span className="font-medium">Notes:</span> {s.notes}</p>}
                {s.resolution_note && <p className="text-sm"><span className="font-medium">Resolution:</span> {s.resolution_note}</p>}
                <DeliveryStopDetail stopId={s.id} names={names} />
                {mode === 'exceptions' && (
                  <div className="flex flex-wrap items-end gap-2">
                    {s.status === 'completed_exceptions' && <Input className="max-w-sm" placeholder="How was it resolved?" value={note} onChange={(e) => setNote(e.target.value)} />}
                    <Button size="sm" onClick={() => resolve(s)}>{s.status === 'completed_exceptions' ? 'Resolve' : 'Mark reviewed'}</Button>
                    {s.status !== 'completed_exceptions' && <span className="text-xs text-muted-foreground">Reschedule or cancel from the Schedule tab.</span>}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
