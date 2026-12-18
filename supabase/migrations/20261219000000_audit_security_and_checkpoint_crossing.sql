-- Audit Remediation Phase 1:
-- 1) Lock down SECURITY DEFINER search_path
-- 2) Remove anonymous read leak on driver_checkpoints (served via /api/track/[token])
-- 3) Scope installation_evidence SELECT to admin / actor / project org members
-- 4) Split consignments_trader_write so Vendors cannot DELETE consignments
-- 5) Add org-scoped SELECT policy on delivery_receipts
-- 6) Add Admin policy on sync_events
-- 7) Implement automatic checkpoint crossing (start_trip, complete_trip, GPS geofence trigger)

-- ---------------------------------------------------------------------------
-- 1. SECURITY DEFINER search_path hygiene
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.is_admin(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.is_super_admin(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.submit_survey_review(uuid, uuid, text, text, double precision, double precision)
  SET search_path = pg_catalog, public;

-- ---------------------------------------------------------------------------
-- 2. Drop anonymous full-table read on driver_checkpoints
--    (Public /track/[token] now reads via server-side token-gated API)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public read checkpoints" ON public.driver_checkpoints;

-- ---------------------------------------------------------------------------
-- 3. Scope installation_evidence SELECT by org / project / actor
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated read installation_evidence" ON public.installation_evidence;
DROP POLICY IF EXISTS "installation_evidence_scoped_select" ON public.installation_evidence;

CREATE POLICY "installation_evidence_scoped_select"
  ON public.installation_evidence
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR uploaded_by = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.installation_tasks it
      WHERE it.id = installation_evidence.task_id
        AND it.assigned_to = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.installation_tasks it
      JOIN public.surveys s ON s.id = it.survey_id
      JOIN public.supply_packages sp ON sp.project_id = s.project_id
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE it.id = installation_evidence.task_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Split consignments_trader_write so Vendors can SELECT but never DELETE
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "consignments_trader_write" ON public.consignments;
DROP POLICY IF EXISTS "consignments_org_select" ON public.consignments;
DROP POLICY IF EXISTS "consignments_trader_mutate" ON public.consignments;

CREATE POLICY "consignments_org_select"
  ON public.consignments
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.supply_packages sp
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE sp.id = consignments.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

CREATE POLICY "consignments_trader_insert"
  ON public.consignments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.supply_packages sp
      JOIN public.organization_members om ON om.organization_id = sp.trader_org_id
      WHERE sp.id = consignments.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

CREATE POLICY "consignments_trader_update"
  ON public.consignments
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.supply_packages sp
      JOIN public.organization_members om ON om.organization_id = sp.trader_org_id
      WHERE sp.id = consignments.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  )
  WITH CHECK (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.supply_packages sp
      JOIN public.organization_members om ON om.organization_id = sp.trader_org_id
      WHERE sp.id = consignments.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

CREATE POLICY "consignments_trader_delete"
  ON public.consignments
  FOR DELETE
  TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.supply_packages sp
      JOIN public.organization_members om ON om.organization_id = sp.trader_org_id
      WHERE sp.id = consignments.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Add org-scoped SELECT policy on delivery_receipts
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "delivery_receipts_org_select" ON public.delivery_receipts;

CREATE POLICY "delivery_receipts_org_select"
  ON public.delivery_receipts
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE c.id = delivery_receipts.consignment_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Admin policy on sync_events (previously 0 policies)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins manage sync_events" ON public.sync_events;

CREATE POLICY "Admins manage sync_events"
  ON public.sync_events
  FOR ALL
  TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 7. Automatic checkpoint crossing (Haversine + start_trip + complete_trip)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.haversine_meters(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT 2 * 6371000 * asin(
    sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2)
      + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.auto_cross_trip_checkpoints()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.trip_id IS NULL THEN
    RETURN NEW;
  END IF;

  UPDATE public.driver_checkpoints cp
  SET
    is_crossed = true,
    crossed_at = COALESCE(cp.crossed_at, NEW.recorded_at, now())
  WHERE cp.trip_id = NEW.trip_id
    AND cp.is_crossed = false
    AND cp.latitude IS NOT NULL
    AND cp.longitude IS NOT NULL
    AND public.haversine_meters(NEW.latitude, NEW.longitude, cp.latitude, cp.longitude) <= 250;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_cross_checkpoints ON public.trip_location_points;
CREATE TRIGGER trg_auto_cross_checkpoints
  AFTER INSERT ON public.trip_location_points
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_cross_trip_checkpoints();

-- Update start_trip to mark origin checkpoint crossed
CREATE OR REPLACE FUNCTION public.start_trip(p_trip_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_trip RECORD;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT * INTO v_trip FROM public.trips WHERE id = p_trip_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found'; END IF;
  IF v_trip.driver_id <> v_actor AND NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Only assigned driver or admin can start trip';
  END IF;
  IF v_trip.status <> 'assigned' THEN
    RAISE EXCEPTION 'Trip must be in assigned state to start (current: %)', v_trip.status;
  END IF;

  UPDATE public.trips
  SET status = 'active', started_at = now(), updated_at = now()
  WHERE id = p_trip_id;

  UPDATE public.consignments
  SET status = 'in_transit'
  WHERE id = v_trip.consignment_id AND status = 'cleared';

  UPDATE public.driver_checkpoints
  SET is_crossed = true, crossed_at = COALESCE(crossed_at, now())
  WHERE (trip_id = p_trip_id OR (trip_id IS NULL AND driver_id = v_trip.driver_id))
    AND is_origin = true
    AND is_crossed = false;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'START_TRIP', 'trips', p_trip_id, jsonb_build_object('consignment_id', v_trip.consignment_id));
END;
$$;

REVOKE ALL ON FUNCTION public.start_trip(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_trip(UUID) TO authenticated;

-- Update complete_trip to mark destination checkpoint crossed
CREATE OR REPLACE FUNCTION public.complete_trip(p_trip_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_trip RECORD;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT * INTO v_trip FROM public.trips WHERE id = p_trip_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found'; END IF;
  IF v_trip.driver_id <> v_actor AND NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Only assigned driver or admin can complete trip';
  END IF;
  IF v_trip.status <> 'active' THEN
    RAISE EXCEPTION 'Trip must be active to complete (current: %)', v_trip.status;
  END IF;

  -- Note: Does NOT mark consignment received; Vendor delivery receipt is separate
  UPDATE public.trips
  SET status = 'completed', completed_at = now(), updated_at = now()
  WHERE id = p_trip_id;

  UPDATE public.driver_checkpoints
  SET is_crossed = true, crossed_at = COALESCE(crossed_at, now())
  WHERE (trip_id = p_trip_id OR (trip_id IS NULL AND driver_id = v_trip.driver_id))
    AND is_destination = true
    AND is_crossed = false;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'COMPLETE_TRIP', 'trips', p_trip_id, jsonb_build_object('consignment_id', v_trip.consignment_id));
END;
$$;

REVOKE ALL ON FUNCTION public.complete_trip(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_trip(UUID) TO authenticated;

-- Safe backfill for already-started / already-completed trips (e.g. CN-2026-5837)
UPDATE public.driver_checkpoints cp
SET is_crossed = true, crossed_at = COALESCE(cp.crossed_at, t.started_at, now())
FROM public.trips t
WHERE (cp.trip_id = t.id OR (cp.trip_id IS NULL AND cp.driver_id = t.driver_id))
  AND cp.is_origin = true
  AND cp.is_crossed = false
  AND t.status IN ('active', 'completed');

UPDATE public.driver_checkpoints cp
SET is_crossed = true, crossed_at = COALESCE(cp.crossed_at, t.completed_at, now())
FROM public.trips t
WHERE (cp.trip_id = t.id OR (cp.trip_id IS NULL AND cp.driver_id = t.driver_id))
  AND cp.is_destination = true
  AND cp.is_crossed = false
  AND t.status = 'completed';
