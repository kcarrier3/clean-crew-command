DROP POLICY "Delivery managers manage series" ON public.supply_delivery_series;
CREATE POLICY "Delivery managers manage series" ON public.supply_delivery_series FOR ALL TO authenticated
  USING ((select public.can_manage_supply_deliveries((select auth.uid())))) WITH CHECK ((select public.can_manage_supply_deliveries((select auth.uid()))));