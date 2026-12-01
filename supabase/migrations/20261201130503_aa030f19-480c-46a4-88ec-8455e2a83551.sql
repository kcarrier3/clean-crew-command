-- 1. Account-level supply responsibility (NULL = setup required)
ALTER TABLE public.job_sites
  ADD COLUMN IF NOT EXISTS supplies_cleaning_provided boolean,
  ADD COLUMN IF NOT EXISTS supplies_consumables_provided boolean;
GRANT SELECT (supplies_cleaning_provided, supplies_consumables_provided),
      INSERT (supplies_cleaning_provided, supplies_consumables_provided),
      UPDATE (supplies_cleaning_provided, supplies_consumables_provided)
  ON public.job_sites TO authenticated;
GRANT ALL ON public.job_sites TO service_role;

-- 2. Stocking profiles
CREATE TABLE public.supply_stock_profiles (
  job_site_id uuid PRIMARY KEY REFERENCES public.job_sites(id) ON DELETE CASCADE,
  storage_instructions text,
  frequency text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.supply_stock_profiles TO authenticated;
GRANT ALL ON public.supply_stock_profiles TO service_role;
ALTER TABLE public.supply_stock_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Supply managers manage stock profiles" ON public.supply_stock_profiles
  FOR ALL TO authenticated USING (public.is_supply_manager(auth.uid())) WITH CHECK (public.is_supply_manager(auth.uid()));

CREATE TABLE public.supply_profile_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_site_id uuid NOT NULL REFERENCES public.job_sites(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.supply_items(id),
  category text NOT NULL CHECK (category IN ('cleaning','consumable')),
  min_qty numeric NOT NULL CHECK (min_qty > 0),
  unit text NOT NULL CHECK (length(trim(unit)) > 0),
  sort_order int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_site_id, item_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.supply_profile_items TO authenticated;
GRANT ALL ON public.supply_profile_items TO service_role;
ALTER TABLE public.supply_profile_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Supply managers manage profile items" ON public.supply_profile_items
  FOR ALL TO authenticated USING (public.is_supply_manager(auth.uid())) WITH CHECK (public.is_supply_manager(auth.uid()));

-- 3. Stops
CREATE TABLE public.supply_delivery_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_site_id uuid NOT NULL REFERENCES public.job_sites(id),
  employee_id uuid NOT NULL REFERENCES public.profiles(id),
  delivery_date date NOT NULL,
  stop_order int NOT NULL DEFAULT 0,
  scope text NOT NULL DEFAULT 'full' CHECK (scope IN ('full','cleaning','consumable','items')),
  scope_item_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','in_progress','completed','completed_exceptions','cancelled')),
  account_name text,
  account_address text,
  storage_instructions text,
  item_count int NOT NULL DEFAULT 0,
  needs_review boolean NOT NULL DEFAULT false,
  review_reason text,
  notes text,
  started_at timestamptz,
  completed_at timestamptz,
  completed_by uuid,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution_note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supply_delivery_stops_emp_date ON public.supply_delivery_stops (employee_id, delivery_date);
CREATE INDEX supply_delivery_stops_site ON public.supply_delivery_stops (job_site_id, delivery_date);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.supply_delivery_stops TO authenticated;
GRANT ALL ON public.supply_delivery_stops TO service_role;
ALTER TABLE public.supply_delivery_stops ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own or managed stops" ON public.supply_delivery_stops FOR SELECT TO authenticated
  USING (employee_id = auth.uid() OR public.is_supply_manager(auth.uid()));
CREATE POLICY "Managers create stops" ON public.supply_delivery_stops FOR INSERT TO authenticated
  WITH CHECK (public.is_supply_manager(auth.uid()));
CREATE POLICY "Managers update stops" ON public.supply_delivery_stops FOR UPDATE TO authenticated
  USING (public.is_supply_manager(auth.uid())) WITH CHECK (public.is_supply_manager(auth.uid()));
CREATE POLICY "Managers delete unstarted stops" ON public.supply_delivery_stops FOR DELETE TO authenticated
  USING (public.is_supply_manager(auth.uid()) AND status = 'scheduled');

CREATE OR REPLACE FUNCTION public.can_access_delivery_stop(_user_id uuid, _stop_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_supply_manager(_user_id)
      OR EXISTS (SELECT 1 FROM public.supply_delivery_stops WHERE id = _stop_id AND employee_id = _user_id);
$$;
REVOKE EXECUTE ON FUNCTION public.can_access_delivery_stop(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_delivery_stop(uuid, uuid) TO authenticated, service_role;

CREATE TABLE public.supply_delivery_stop_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stop_id uuid NOT NULL REFERENCES public.supply_delivery_stops(id) ON DELETE CASCADE,
  profile_item_id uuid,
  item_id uuid,
  item_name text NOT NULL,
  category text NOT NULL,
  min_qty numeric NOT NULL,
  unit text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  result text CHECK (result IN ('ok','short')),
  remaining_qty numeric,
  shortage_reason text,
  delivered_qty numeric,
  note text,
  addressed_at timestamptz,
  addressed_by uuid
);
CREATE INDEX supply_delivery_stop_items_stop ON public.supply_delivery_stop_items (stop_id);
GRANT SELECT ON public.supply_delivery_stop_items TO authenticated;
GRANT ALL ON public.supply_delivery_stop_items TO service_role;
ALTER TABLE public.supply_delivery_stop_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read accessible stop items" ON public.supply_delivery_stop_items FOR SELECT TO authenticated
  USING (public.can_access_delivery_stop(auth.uid(), stop_id));

CREATE TABLE public.supply_delivery_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stop_id uuid NOT NULL REFERENCES public.supply_delivery_stops(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  uploaded_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.supply_delivery_photos TO authenticated;
GRANT ALL ON public.supply_delivery_photos TO service_role;
ALTER TABLE public.supply_delivery_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read accessible stop photos" ON public.supply_delivery_photos FOR SELECT TO authenticated
  USING (public.can_access_delivery_stop(auth.uid(), stop_id));
CREATE POLICY "Add photos to open accessible stops" ON public.supply_delivery_photos FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = auth.uid() AND public.can_access_delivery_stop(auth.uid(), stop_id)
    AND EXISTS (SELECT 1 FROM public.supply_delivery_stops s WHERE s.id = stop_id AND s.status IN ('scheduled','in_progress')));

CREATE TABLE public.supply_delivery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stop_id uuid NOT NULL REFERENCES public.supply_delivery_stops(id) ON DELETE CASCADE,
  actor_id uuid,
  action text NOT NULL,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supply_delivery_events_stop ON public.supply_delivery_events (stop_id);
GRANT SELECT ON public.supply_delivery_events TO authenticated;
GRANT ALL ON public.supply_delivery_events TO service_role;
ALTER TABLE public.supply_delivery_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read accessible stop history" ON public.supply_delivery_events FOR SELECT TO authenticated
  USING (public.can_access_delivery_stop(auth.uid(), stop_id));

-- updated_at triggers
CREATE TRIGGER trg_supply_stock_profiles_updated BEFORE UPDATE ON public.supply_stock_profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_supply_profile_items_updated BEFORE UPDATE ON public.supply_profile_items FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_supply_delivery_stops_updated BEFORE UPDATE ON public.supply_delivery_stops FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4. Checklist snapshot builder
CREATE OR REPLACE FUNCTION public.supply_build_stop_items(_stop_id uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; n int;
BEGIN
  SELECT * INTO s FROM public.supply_delivery_stops WHERE id = _stop_id;
  DELETE FROM public.supply_delivery_stop_items WHERE stop_id = _stop_id;
  INSERT INTO public.supply_delivery_stop_items (stop_id, profile_item_id, item_id, item_name, category, min_qty, unit, sort_order)
  SELECT _stop_id, pi.id, pi.item_id, si.name, pi.category, pi.min_qty, pi.unit, pi.sort_order
  FROM public.supply_profile_items pi
  JOIN public.supply_items si ON si.id = pi.item_id
  JOIN public.job_sites js ON js.id = pi.job_site_id
  WHERE pi.job_site_id = s.job_site_id AND pi.active
    AND ((pi.category = 'cleaning' AND js.supplies_cleaning_provided IS TRUE)
      OR (pi.category = 'consumable' AND js.supplies_consumables_provided IS TRUE))
    AND (s.scope = 'full'
      OR (s.scope IN ('cleaning','consumable') AND pi.category = s.scope)
      OR (s.scope = 'items' AND pi.id = ANY (s.scope_item_ids)));
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.supply_delivery_stops st SET
    item_count = n,
    account_name = js.name,
    account_address = concat_ws(', ', nullif(js.address,''), nullif(js.city,''), nullif(js.state,'')),
    storage_instructions = p.storage_instructions
  FROM public.job_sites js LEFT JOIN public.supply_stock_profiles p ON p.job_site_id = js.id
  WHERE st.id = _stop_id AND js.id = st.job_site_id;
  IF n = 0 THEN
    UPDATE public.supply_delivery_stops SET needs_review = true,
      review_reason = 'Setup required: no items in scope for this account. This stop cannot be completed until the profile is configured.'
    WHERE id = _stop_id;
  END IF;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.supply_build_stop_items(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.supply_build_stop_items(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.supply_stop_before_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE site_active boolean; prof_active boolean;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.job_site_id IS DISTINCT FROM OLD.job_site_id
     OR (NEW.delivery_date IS DISTINCT FROM OLD.delivery_date AND NEW.status IN ('scheduled','in_progress')) THEN
    SELECT js.active, coalesce(p.active, true) INTO site_active, prof_active
    FROM public.job_sites js LEFT JOIN public.supply_stock_profiles p ON p.job_site_id = js.id
    WHERE js.id = NEW.job_site_id;
    IF NOT coalesce(site_active, false) OR NOT prof_active THEN
      RAISE EXCEPTION 'This account or its stocking profile is inactive and cannot be scheduled.';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('completed','completed_exceptions')
     AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.job_site_id IS DISTINCT FROM OLD.job_site_id
       OR NEW.delivery_date IS DISTINCT FROM OLD.delivery_date OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.scope IS DISTINCT FROM OLD.scope OR NEW.scope_item_ids IS DISTINCT FROM OLD.scope_item_ids) THEN
    RAISE EXCEPTION 'Completed stops are part of history and cannot be changed.';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'scheduled'
     AND (NEW.scope IS DISTINCT FROM OLD.scope OR NEW.scope_item_ids IS DISTINCT FROM OLD.scope_item_ids OR NEW.job_site_id IS DISTINCT FROM OLD.job_site_id) THEN
    RAISE EXCEPTION 'Only stops that have not started can change account or scope.';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.supply_stop_before_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_supply_stop_before_write BEFORE INSERT OR UPDATE ON public.supply_delivery_stops
  FOR EACH ROW EXECUTE FUNCTION public.supply_stop_before_write();

CREATE OR REPLACE FUNCTION public.supply_stop_after_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.supply_build_stop_items(NEW.id);
    INSERT INTO public.supply_delivery_events (stop_id, actor_id, action, detail)
    VALUES (NEW.id, auth.uid(), 'scheduled', jsonb_build_object('date', NEW.delivery_date, 'employee_id', NEW.employee_id, 'scope', NEW.scope));
    RETURN NEW;
  END IF;
  IF NEW.scope IS DISTINCT FROM OLD.scope OR NEW.scope_item_ids IS DISTINCT FROM OLD.scope_item_ids OR NEW.job_site_id IS DISTINCT FROM OLD.job_site_id THEN
    PERFORM public.supply_build_stop_items(NEW.id);
    INSERT INTO public.supply_delivery_events (stop_id, actor_id, action, detail)
    VALUES (NEW.id, auth.uid(), 'scope_changed', jsonb_build_object('scope', NEW.scope));
  END IF;
  IF NEW.delivery_date IS DISTINCT FROM OLD.delivery_date OR NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN
    INSERT INTO public.supply_delivery_events (stop_id, actor_id, action, detail)
    VALUES (NEW.id, auth.uid(), 'rescheduled', jsonb_build_object('from_date', OLD.delivery_date, 'to_date', NEW.delivery_date, 'from_employee', OLD.employee_id, 'to_employee', NEW.employee_id));
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'cancelled' THEN
    INSERT INTO public.supply_delivery_events (stop_id, actor_id, action) VALUES (NEW.id, auth.uid(), 'cancelled');
  END IF;
  IF NEW.resolved_at IS NOT NULL AND OLD.resolved_at IS NULL THEN
    INSERT INTO public.supply_delivery_events (stop_id, actor_id, action, detail)
    VALUES (NEW.id, auth.uid(), 'resolved', jsonb_build_object('note', NEW.resolution_note));
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.supply_stop_after_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_supply_stop_after_write AFTER INSERT OR UPDATE ON public.supply_delivery_stops
  FOR EACH ROW EXECUTE FUNCTION public.supply_stop_after_write();

-- 5. Reconcile future unstarted stops
CREATE OR REPLACE FUNCTION public.supply_reconcile_account(_job_site_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; inactive boolean;
BEGIN
  SELECT NOT js.active OR coalesce(NOT p.active, false) INTO inactive
  FROM public.job_sites js LEFT JOIN public.supply_stock_profiles p ON p.job_site_id = js.id WHERE js.id = _job_site_id;
  FOR r IN SELECT s.id FROM public.supply_delivery_stops s
    WHERE s.job_site_id = _job_site_id AND s.status = 'scheduled' AND s.delivery_date >= current_date
      AND NOT EXISTS (SELECT 1 FROM public.supply_delivery_stop_items i WHERE i.stop_id = s.id AND i.result IS NOT NULL)
  LOOP
    PERFORM public.supply_build_stop_items(r.id);
    UPDATE public.supply_delivery_stops SET needs_review = true,
      review_reason = CASE WHEN inactive THEN 'Account or profile deactivated - reschedule or cancel this stop.'
                           WHEN item_count = 0 THEN review_reason ELSE _reason END
    WHERE id = r.id;
    INSERT INTO public.supply_delivery_events (stop_id, actor_id, action, detail)
    VALUES (r.id, auth.uid(), 'checklist_reconciled', jsonb_build_object('reason', _reason));
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.supply_reconcile_account(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.supply_reconcile_account(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.supply_profile_items_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.supply_reconcile_account(coalesce(NEW.job_site_id, OLD.job_site_id), 'Stocking profile changed - checklist refreshed, please review.');
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.supply_profile_items_changed() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_supply_profile_items_changed AFTER INSERT OR UPDATE OR DELETE ON public.supply_profile_items
  FOR EACH ROW EXECUTE FUNCTION public.supply_profile_items_changed();
CREATE TRIGGER trg_supply_stock_profiles_changed AFTER INSERT OR UPDATE OR DELETE ON public.supply_stock_profiles
  FOR EACH ROW EXECUTE FUNCTION public.supply_profile_items_changed();

CREATE OR REPLACE FUNCTION public.supply_job_site_flags_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.supplies_cleaning_provided IS DISTINCT FROM OLD.supplies_cleaning_provided
     OR NEW.supplies_consumables_provided IS DISTINCT FROM OLD.supplies_consumables_provided
     OR NEW.active IS DISTINCT FROM OLD.active THEN
    PERFORM public.supply_reconcile_account(NEW.id, 'Account supply responsibility changed - checklist refreshed, please review.');
  END IF;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.supply_job_site_flags_changed() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_supply_job_site_flags_changed AFTER UPDATE ON public.job_sites
  FOR EACH ROW EXECUTE FUNCTION public.supply_job_site_flags_changed();

-- 6. Employee RPCs
CREATE OR REPLACE FUNCTION public.save_supply_delivery_item(_item_id uuid, _result text, _remaining_qty numeric, _reason text, _delivered_qty numeric, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record;
BEGIN
  SELECT st.* INTO s FROM public.supply_delivery_stop_items i JOIN public.supply_delivery_stops st ON st.id = i.stop_id WHERE i.id = _item_id;
  IF s.id IS NULL OR NOT public.can_access_delivery_stop(auth.uid(), s.id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF s.status NOT IN ('scheduled','in_progress') THEN RAISE EXCEPTION 'This stop is already closed.'; END IF;
  IF _result IS NOT NULL AND _result NOT IN ('ok','short') THEN RAISE EXCEPTION 'Invalid result'; END IF;
  IF _result = 'short' AND (_remaining_qty IS NULL OR _remaining_qty < 0 OR coalesce(trim(_reason),'') = '') THEN
    RAISE EXCEPTION 'A shortage needs the quantity left on site and a reason.';
  END IF;
  IF _delivered_qty IS NOT NULL AND _delivered_qty < 0 THEN RAISE EXCEPTION 'Delivered quantity cannot be negative.'; END IF;
  UPDATE public.supply_delivery_stop_items SET result = _result,
    remaining_qty = CASE WHEN _result = 'short' THEN _remaining_qty END,
    shortage_reason = CASE WHEN _result = 'short' THEN trim(_reason) END,
    delivered_qty = _delivered_qty, note = nullif(trim(coalesce(_note,'')),''),
    addressed_at = CASE WHEN _result IS NULL THEN NULL ELSE now() END,
    addressed_by = CASE WHEN _result IS NULL THEN NULL ELSE auth.uid() END
  WHERE id = _item_id;
  IF s.status = 'scheduled' THEN
    UPDATE public.supply_delivery_stops SET status = 'in_progress', started_at = now() WHERE id = s.id;
    INSERT INTO public.supply_delivery_events (stop_id, actor_id, action) VALUES (s.id, auth.uid(), 'started');
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_supply_delivery_item(uuid, text, numeric, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_supply_delivery_item(uuid, text, numeric, text, numeric, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.save_supply_delivery_notes(_stop_id uuid, _notes text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_access_delivery_stop(auth.uid(), _stop_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  UPDATE public.supply_delivery_stops SET notes = nullif(trim(coalesce(_notes,'')),'')
  WHERE id = _stop_id AND status IN ('scheduled','in_progress');
  IF NOT FOUND THEN RAISE EXCEPTION 'This stop is already closed.'; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_supply_delivery_notes(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_supply_delivery_notes(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_supply_delivery_stop(_stop_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; open_n int; short_n int; new_status text;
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

-- 7. Private photo storage policies (bucket created separately)
CREATE POLICY "Delivery photos read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'supply-delivery-photos' AND public.can_access_delivery_stop(auth.uid(), ((storage.foldername(name))[1])::uuid));
CREATE POLICY "Delivery photos upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'supply-delivery-photos' AND public.can_access_delivery_stop(auth.uid(), ((storage.foldername(name))[1])::uuid));