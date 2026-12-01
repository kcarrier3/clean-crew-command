ALTER TABLE public.supply_delivery_stop_items ADD COLUMN IF NOT EXISTS movement_id uuid REFERENCES public.supply_movements(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.can_manage_supply_deliveries(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_manage_supply_pricing(_user_id)
      OR public.has_role(_user_id, 'admin'::app_role)
      OR EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id
                 AND job_title IN ('Administrator','Janitorial Manager','Project Crew Lead'))
      OR (public.has_role(_user_id, 'manager'::app_role)
          AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND job_title = 'Supply'));
$$;
REVOKE EXECUTE ON FUNCTION public.can_manage_supply_deliveries(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_supply_deliveries(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_access_delivery_stop(_user_id uuid, _stop_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_manage_supply_deliveries(_user_id)
      OR EXISTS (SELECT 1 FROM public.supply_delivery_stops WHERE id = _stop_id AND employee_id = _user_id);
$$;

DROP POLICY IF EXISTS "Supply managers manage stock profiles" ON public.supply_stock_profiles;
CREATE POLICY "Supply managers manage stock profiles" ON public.supply_stock_profiles
  FOR ALL TO authenticated USING (public.can_manage_supply_deliveries(auth.uid())) WITH CHECK (public.can_manage_supply_deliveries(auth.uid()));
DROP POLICY IF EXISTS "Supply managers manage profile items" ON public.supply_profile_items;
CREATE POLICY "Supply managers manage profile items" ON public.supply_profile_items
  FOR ALL TO authenticated USING (public.can_manage_supply_deliveries(auth.uid())) WITH CHECK (public.can_manage_supply_deliveries(auth.uid()));
DROP POLICY IF EXISTS "Read own or managed stops" ON public.supply_delivery_stops;
CREATE POLICY "Read own or managed stops" ON public.supply_delivery_stops FOR SELECT TO authenticated
  USING (employee_id = auth.uid() OR public.can_manage_supply_deliveries(auth.uid()));
DROP POLICY IF EXISTS "Managers create stops" ON public.supply_delivery_stops;
CREATE POLICY "Managers create stops" ON public.supply_delivery_stops FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_supply_deliveries(auth.uid()));
DROP POLICY IF EXISTS "Managers update stops" ON public.supply_delivery_stops;
CREATE POLICY "Managers update stops" ON public.supply_delivery_stops FOR UPDATE TO authenticated
  USING (public.can_manage_supply_deliveries(auth.uid())) WITH CHECK (public.can_manage_supply_deliveries(auth.uid()));
DROP POLICY IF EXISTS "Managers delete unstarted stops" ON public.supply_delivery_stops;
CREATE POLICY "Managers delete unstarted stops" ON public.supply_delivery_stops FOR DELETE TO authenticated
  USING (public.can_manage_supply_deliveries(auth.uid()) AND status = 'scheduled');

CREATE OR REPLACE FUNCTION public.complete_supply_delivery_stop(_stop_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; open_n int; short_n int; new_status text; it record;
  v_from uuid; v_to uuid; v_mov uuid;
BEGIN
  SELECT * INTO s FROM public.supply_delivery_stops WHERE id = _stop_id FOR UPDATE;
  IF s.id IS NULL OR NOT public.can_access_delivery_stop(auth.uid(), _stop_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF s.status NOT IN ('scheduled','in_progress') THEN RAISE EXCEPTION 'This stop is already closed.'; END IF;
  IF s.item_count = 0 OR NOT EXISTS (SELECT 1 FROM public.supply_delivery_stop_items WHERE stop_id = _stop_id) THEN
    RAISE EXCEPTION 'This stop has no checklist items. Ask your manager to set up the account profile.';
  END IF;
  SELECT count(*) FILTER (WHERE result IS NULL), count(*) FILTER (WHERE result = 'short')
    INTO open_n, short_n FROM public.supply_delivery_stop_items WHERE stop_id = _stop_id;
  IF open_n > 0 THEN RAISE EXCEPTION 'Every item must be marked before completing (% left).', open_n; END IF;

  -- Record a drop-off (sell movement) for every quantity left at the account.
  IF EXISTS (SELECT 1 FROM public.supply_delivery_stop_items WHERE stop_id = _stop_id
             AND coalesce(delivered_qty,0) > 0 AND item_id IS NOT NULL AND movement_id IS NULL) THEN
    SELECT id INTO v_from FROM public.supply_locations WHERE kind = 'warehouse' AND active
      ORDER BY (name = 'Main Warehouse') DESC, created_at LIMIT 1;
    IF v_from IS NULL THEN RAISE EXCEPTION 'No active warehouse is set up to take delivered supplies from.'; END IF;
    SELECT id INTO v_to FROM public.supply_locations WHERE kind = 'account' AND job_site_id = s.job_site_id
      ORDER BY active DESC, created_at LIMIT 1;
    FOR it IN SELECT * FROM public.supply_delivery_stop_items WHERE stop_id = _stop_id
              AND coalesce(delivered_qty,0) > 0 AND item_id IS NOT NULL AND movement_id IS NULL LOOP
      INSERT INTO public.supply_movements (item_id, from_location_id, to_location_id, movement_type, quantity,
        job_site_id, reference, notes, created_by)
      VALUES (it.item_id, v_from, v_to, 'sell', it.delivered_qty, s.job_site_id,
        'Supply delivery ' || to_char(s.delivery_date, 'YYYY-MM-DD'), 'Left during supply delivery stop', auth.uid())
      RETURNING id INTO v_mov;
      UPDATE public.supply_delivery_stop_items SET movement_id = v_mov WHERE id = it.id;
    END LOOP;
  END IF;

  new_status := CASE WHEN short_n > 0 THEN 'completed_exceptions' ELSE 'completed' END;
  UPDATE public.supply_delivery_stops SET status = new_status, completed_at = now(), completed_by = auth.uid(),
    started_at = coalesce(started_at, now()) WHERE id = _stop_id;
  INSERT INTO public.supply_delivery_events (stop_id, actor_id, action, detail)
  VALUES (_stop_id, auth.uid(), new_status, jsonb_build_object('shortages', short_n,
    'snapshot', (SELECT jsonb_agg(to_jsonb(i) - 'stop_id') FROM public.supply_delivery_stop_items i WHERE i.stop_id = _stop_id)));
  RETURN new_status;
END $$;
REVOKE EXECUTE ON FUNCTION public.complete_supply_delivery_stop(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_supply_delivery_stop(uuid) TO authenticated, service_role;