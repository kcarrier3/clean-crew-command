import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Camera, Check, MapPin, Truck, AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { completionOutcome, STATUS_LABEL, validateItemResult } from '@/lib/supplyDeliveries';

const db = supabase as any;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Today's assigned supply delivery stops. Renders nothing for people with no stops today. */
export default function MyDeliveries() {
  const { user } = useAuth();
  const [stops, setStops] = useState<any[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!user) return;
    const { data } = await db.from('supply_delivery_stops').select('*, supply_delivery_stop_items(result)')
      .eq('employee_id', user.id).eq('delivery_date', today()).neq('status', 'cancelled').order('stop_order');
    setStops(data || []);
  }, [user]);
  useEffect(() => { load(); }, [load]);
  if (!stops.length) return null;
  const done = stops.filter((s) => s.status.startsWith('completed')).length;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg"><Truck className="h-5 w-5 text-primary" /> My Deliveries <Badge>{done}/{stops.length}</Badge></CardTitle>
        <Progress value={(done / stops.length) * 100} />
      </CardHeader>
      <CardContent className="space-y-2">
        {stops.map((s, i) => {
          const marked = (s.supply_delivery_stop_items || []).filter((x: any) => x.result).length;
          return (
            <div key={s.id} className="rounded-md border p-3">
              <button className="flex w-full items-start gap-2 text-left" onClick={() => setOpenId(openId === s.id ? null : s.id)}>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{i + 1}. {s.account_name}</div>
                  {s.account_address && <div className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3" />{s.account_address}</div>}
                  <div className="text-xs text-muted-foreground">{marked}/{s.item_count} items</div>
                </div>
                <Badge variant={s.status === 'completed_exceptions' ? 'destructive' : s.status === 'completed' ? 'secondary' : 'outline'}>{STATUS_LABEL[s.status]}</Badge>
              </button>
              {openId === s.id && <StopWork stop={s} onChange={load} />}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function StopWork({ stop, onChange }: { stop: any; onChange: () => void }) {
  const { toast } = useToast();
  const { user } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [notes, setNotes] = useState(stop.notes || '');
  const [photos, setPhotos] = useState(0);
  const closed = !['scheduled', 'in_progress'].includes(stop.status);
  const load = useCallback(async () => {
    const [{ data }, { count }] = await Promise.all([
      db.from('supply_delivery_stop_items').select('*').eq('stop_id', stop.id).order('category').order('sort_order'),
      db.from('supply_delivery_photos').select('id', { count: 'exact', head: true }).eq('stop_id', stop.id),
    ]);
    setItems(data || []); setPhotos(count || 0);
  }, [stop.id]);
  useEffect(() => { load(); }, [load]);

  const fail = (e: any) => toast({ title: 'Could not save', description: e.message || String(e), variant: 'destructive' });
  const save = async (i: any, patch: any) => {
    const next = { ...i, ...patch };
    const v = validateItemResult({ result: next.result, remaining_qty: next.remaining_qty === '' ? null : next.remaining_qty, shortage_reason: next.shortage_reason });
    if (v) { setItems((xs) => xs.map((x) => (x.id === i.id ? next : x))); return; }
    setItems((xs) => xs.map((x) => (x.id === i.id ? next : x)));
    const { error } = await db.rpc('save_supply_delivery_item', {
      _item_id: i.id, _result: next.result,
      _remaining_qty: next.result === 'short' ? Number(next.remaining_qty) : null,
      _reason: next.shortage_reason || null,
      _delivered_qty: next.delivered_qty === '' || next.delivered_qty == null ? null : Number(next.delivered_qty),
      _note: next.note || null,
    });
    if (error) fail(error); else onChange();
  };
  const saveNotes = async () => { const { error } = await db.rpc('save_supply_delivery_notes', { _stop_id: stop.id, _notes: notes }); if (error) fail(error); };
  const upload = async (f: File | undefined) => {
    if (!f || !user) return;
    const path = `${stop.id}/${Date.now()}-${f.name.replace(/[^\w.-]/g, '_')}`;
    const { error } = await supabase.storage.from('supply-delivery-photos').upload(path, f, { contentType: f.type });
    if (error) return fail(error);
    const { error: e2 } = await db.from('supply_delivery_photos').insert({ stop_id: stop.id, storage_path: path, uploaded_by: user.id });
    if (e2) return fail(e2);
    setPhotos((n) => n + 1);
  };
  const complete = async () => {
    const out = completionOutcome(items);
    if (out.ok === false) return toast({ title: out.error, variant: 'destructive' });
    await saveNotes();
    const { data, error } = await db.rpc('complete_supply_delivery_stop', { _stop_id: stop.id });
    if (error) return fail(error);
    toast({ title: data === 'completed_exceptions' ? 'Completed with shortages — your manager was notified' : 'Stop completed' });
    window.dispatchEvent(new Event('supply-delivery-completed'));
    onChange();
  };

  if (!items.length) return <p className="mt-2 text-sm text-muted-foreground">This stop has no checklist yet. Ask your manager to set up the account’s supply profile.</p>;
  const groups: [string, any[]][] = [['Cleaning supplies', items.filter((i) => i.category === 'cleaning')], ['Consumables', items.filter((i) => i.category === 'consumable')]];
  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      {stop.storage_instructions && <p className="rounded bg-muted p-2 text-sm">{stop.storage_instructions}</p>}
      <p className="text-xs text-muted-foreground">After restocking, confirm each item is at or above its minimum — or record what's left and why.</p>
      {groups.filter(([, g]) => g.length).map(([label, g]) => (
        <div key={label} className="space-y-2">
          <div className="text-sm font-medium">{label}</div>
          {g.map((i) => (
            <div key={i.id} className="space-y-2 rounded-md border p-2">
              <div className="text-sm">{i.item_name} <span className="text-muted-foreground">· min {i.min_qty} {i.unit}</span></div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={closed} variant={i.result === 'ok' ? 'default' : 'outline'} onClick={() => save(i, { result: 'ok' })}><Check className="mr-1 h-4 w-4" />At/above min</Button>
                <Button size="sm" disabled={closed} variant={i.result === 'short' ? 'destructive' : 'outline'} onClick={() => setItems((xs) => xs.map((x) => (x.id === i.id ? { ...x, result: 'short' } : x)))}><AlertTriangle className="mr-1 h-4 w-4" />Short</Button>
              </div>
              {i.result === 'short' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input type="number" min="0" step="any" inputMode="decimal" disabled={closed} placeholder={`Left on site (${i.unit})`} defaultValue={i.remaining_qty ?? ''} onBlur={(e) => save(i, { remaining_qty: e.target.value })} />
                  <Input disabled={closed} placeholder="Reason (e.g. out of stock in truck)" defaultValue={i.shortage_reason ?? ''} onBlur={(e) => save(i, { shortage_reason: e.target.value })} />
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <Input type="number" min="0" step="any" inputMode="decimal" disabled={closed || !i.result} placeholder="Qty left (taken from inventory)" defaultValue={i.delivered_qty ?? ''} onBlur={(e) => i.result && save(i, { delivered_qty: e.target.value })} />
                <Input disabled={closed || !i.result} placeholder="Note (optional)" defaultValue={i.note ?? ''} onBlur={(e) => i.result && save(i, { note: e.target.value })} />
              </div>
            </div>
          ))}
        </div>
      ))}
      <Textarea disabled={closed} placeholder="Stop notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} />
      <div className="flex flex-wrap items-center gap-2">
        {!closed && (
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-3 py-1.5 text-sm">
            <Camera className="h-4 w-4" /> Add photo
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        )}
        <span className="text-xs text-muted-foreground">{photos} photo(s)</span>
        {!closed && <Button className="ml-auto" onClick={complete}>Complete stop</Button>}
      </div>
    </div>
  );
}
