import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { STATUS_LABEL } from '@/lib/supplyDeliveries';

const db = supabase as any;

/** Read-only view of a stop: checklist snapshot, notes, private photos, and history. */
export default function DeliveryStopDetail({ stopId, names }: { stopId: string; names?: Map<string, string> }) {
  const [items, setItems] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      const [{ data: it }, { data: ev }, { data: ph }] = await Promise.all([
        db.from('supply_delivery_stop_items').select('*').eq('stop_id', stopId).order('category').order('sort_order'),
        db.from('supply_delivery_events').select('*').eq('stop_id', stopId).order('created_at'),
        db.from('supply_delivery_photos').select('storage_path').eq('stop_id', stopId),
      ]);
      setItems(it || []); setEvents(ev || []);
      const urls: string[] = [];
      for (const p of ph || []) {
        const { data } = await supabase.storage.from('supply-delivery-photos').createSignedUrl(p.storage_path, 3600);
        if (data?.signedUrl) urls.push(data.signedUrl);
      }
      setPhotos(urls);
    })();
  }, [stopId]);

  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1">
        {items.length === 0 && <p className="text-muted-foreground">No checklist items.</p>}
        {items.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-2 border-b py-1">
            <span className="flex-1 min-w-0">{i.item_name} <span className="text-muted-foreground">· min {i.min_qty} {i.unit}</span></span>
            {i.result === 'ok' && <Badge variant="secondary">At/above minimum</Badge>}
            {i.result === 'short' && <Badge variant="destructive">Short: {i.remaining_qty} left — {i.shortage_reason}</Badge>}
            {!i.result && <Badge variant="outline">Not marked</Badge>}
            {i.delivered_qty != null && <span className="text-xs text-muted-foreground">delivered {i.delivered_qty}</span>}
            {i.note && <span className="w-full text-xs text-muted-foreground">{i.note}</span>}
          </div>
        ))}
      </div>
      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="Delivery photo" className="h-20 w-20 rounded object-cover" /></a>)}
        </div>
      )}
      {events.length > 0 && (
        <div className="space-y-0.5 text-xs text-muted-foreground">
          {events.map((e) => (
            <div key={e.id}>
              {new Date(e.created_at).toLocaleString()} · {STATUS_LABEL[e.action] || e.action.replace(/_/g, ' ')}
              {e.actor_id && names?.get(e.actor_id) ? ` · ${names.get(e.actor_id)}` : ''}
              {e.detail?.reason ? ` · ${e.detail.reason}` : ''}{e.detail?.note ? ` · ${e.detail.note}` : ''}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
