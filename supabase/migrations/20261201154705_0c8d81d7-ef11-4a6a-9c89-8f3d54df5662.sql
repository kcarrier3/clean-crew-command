ALTER TABLE public.supply_delivery_stops ADD COLUMN IF NOT EXISTS series_id uuid;
CREATE INDEX IF NOT EXISTS supply_delivery_stops_series ON public.supply_delivery_stops (series_id, delivery_date);