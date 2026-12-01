import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { SupplyFlag } from '@/lib/supplyDeliveries';

const Opt = ({ id, label, value, onChange }: { id: string; label: string; value: SupplyFlag; onChange: (v: SupplyFlag) => void }) => (
  <div className="space-y-1">
    <Label htmlFor={id}>{label}</Label>
    <Select value={value} onValueChange={(v) => onChange(v as SupplyFlag)}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="unset">Not set (setup required)</SelectItem>
        <SelectItem value="yes">Yes, we provide</SelectItem>
        <SelectItem value="no">No, customer provides</SelectItem>
      </SelectContent>
    </Select>
  </div>
);

/** Account-level supply responsibility. The account is the single source of truth for supply deliveries. */
export default function SupplyResponsibilityFields({ cleaning, consumables, onChange }: {
  cleaning: SupplyFlag; consumables: SupplyFlag;
  onChange: (v: Partial<{ supplies_cleaning: SupplyFlag; supplies_consumables: SupplyFlag }>) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="text-sm font-medium">Supply responsibility</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Opt id="supplies_cleaning" label="Company-provided cleaning supplies" value={cleaning} onChange={(v) => onChange({ supplies_cleaning: v })} />
        <Opt id="supplies_consumables" label="Company-provided consumables" value={consumables} onChange={(v) => onChange({ supplies_consumables: v })} />
      </div>
      <p className="text-xs text-muted-foreground">Consumables are paper towels, toilet paper, liners, soap, etc. Supply deliveries follow these settings.</p>
    </div>
  );
}
