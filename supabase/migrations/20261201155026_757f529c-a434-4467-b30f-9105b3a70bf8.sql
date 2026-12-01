CREATE TABLE public.supply_delivery_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL,
  job_site_ids uuid[] NOT NULL,
  scope text NOT NULL DEFAULT 'full' CHECK (scope IN ('full','cleaning','consumable','items')),
  scope_item_ids uuid[] NOT NULL DEFAULT '{}',
  repeat_every text NOT NULL CHECK (repeat_every IN ('weekly','biweekly','monthly')),
  start_date date NOT NULL,
  until_date date,
  generated_through date,
  active boolean NOT NULL DEFAULT true,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.supply_delivery_series TO authenticated;
GRANT ALL ON public.supply_delivery_series TO service_role;
ALTER TABLE public.supply_delivery_series ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Delivery managers manage series" ON public.supply_delivery_series FOR ALL TO authenticated
  USING (public.can_manage_supply_deliveries(auth.uid())) WITH CHECK (public.can_manage_supply_deliveries(auth.uid()));
CREATE TRIGGER supply_delivery_series_updated BEFORE UPDATE ON public.supply_delivery_series
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.supply_extend_series(_series_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; d date; i int; horizon date; last_d date; site uuid; n int := 0; ord int; pos int;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_manage_supply_deliveries(auth.uid()) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  FOR r IN SELECT * FROM public.supply_delivery_series WHERE active AND (_series_id IS NULL OR id = _series_id) FOR UPDATE LOOP
    horizon := (now() AT TIME ZONE 'America/New_York')::date + 56;
    IF r.until_date IS NOT NULL AND r.until_date < horizon THEN horizon := r.until_date; END IF;
    last_d := r.generated_through;
    i := 0;
    LOOP
      d := CASE r.repeat_every WHEN 'weekly' THEN r.start_date + i * 7 WHEN 'biweekly' THEN r.start_date + i * 14
           ELSE (r.start_date + make_interval(months => i))::date END;
      EXIT WHEN d > horizon OR i > 2000;
      i := i + 1;
      CONTINUE WHEN r.repeat_every = 'monthly' AND extract(day FROM d) <> extract(day FROM r.start_date);
      CONTINUE WHEN r.generated_through IS NOT NULL AND d <= r.generated_through;
      SELECT count(*) INTO ord FROM public.supply_delivery_stops WHERE employee_id = r.employee_id AND delivery_date = d AND status <> 'cancelled';
      pos := 0;
      FOREACH site IN ARRAY r.job_site_ids LOOP
        IF EXISTS (SELECT 1 FROM public.job_sites js LEFT JOIN public.supply_stock_profiles p ON p.job_site_id = js.id
                   WHERE js.id = site AND js.active AND coalesce(p.active, true))
           AND NOT EXISTS (SELECT 1 FROM public.supply_delivery_stops WHERE series_id = r.id AND job_site_id = site AND delivery_date = d) THEN
          INSERT INTO public.supply_delivery_stops (job_site_id, employee_id, delivery_date, stop_order, scope, scope_item_ids, series_id, created_by)
          VALUES (site, r.employee_id, d, ord + pos, r.scope, r.scope_item_ids, r.id, r.created_by);
          pos := pos + 1; n := n + 1;
        END IF;
      END LOOP;
      last_d := d;
    END LOOP;
    UPDATE public.supply_delivery_series SET generated_through = greatest(coalesce(last_d, horizon), coalesce(generated_through, last_d)),
      active = CASE WHEN until_date IS NOT NULL AND until_date <= horizon THEN false ELSE active END
     WHERE id = r.id;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.supply_extend_series(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supply_extend_series(uuid) TO authenticated, service_role;

SELECT cron.schedule('supply-extend-delivery-series', '15 6 * * *', $$SELECT public.supply_extend_series(NULL)$$);