-- ============================================================================
-- SuryaNexa Solar Street Management — Complete Ecosystem Additive Migration
-- Safe, additive, idempotent; preserves all existing survey/agent/driver data
-- ============================================================================

-- 1. Products Catalog (Trader-owned or shared)
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'solar_component',
  unit TEXT NOT NULL DEFAULT 'nos',
  specifications JSONB DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_org ON public.products(organization_id);

-- 2. Supply Package Items (Requested quantities per supply package)
CREATE TABLE IF NOT EXISTS public.supply_package_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supply_package_id UUID NOT NULL REFERENCES public.supply_packages(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  sku TEXT,
  unit TEXT NOT NULL DEFAULT 'nos',
  required_qty INTEGER NOT NULL CHECK (required_qty > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supply_pkg_items_pkg ON public.supply_package_items(supply_package_id);

-- 3. Loading Tasks (Trader warehouse loading workflow, distinct from installation)
CREATE TABLE IF NOT EXISTS public.loading_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consignment_id UUID NOT NULL REFERENCES public.consignments(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'loaded', 'verified', 'recheck_required')),
  loaded_qty INTEGER,
  drive_file_id TEXT,
  remarks TEXT,
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loading_tasks_consignment ON public.loading_tasks(consignment_id);
CREATE INDEX IF NOT EXISTS idx_loading_tasks_assigned ON public.loading_tasks(assigned_to);

-- 4. Trips (Transport execution separated from Consignments; supports retries/replacement)
CREATE TABLE IF NOT EXISTS public.trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consignment_id UUID NOT NULL REFERENCES public.consignments(id) ON DELETE CASCADE,
  driver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  vehicle_number TEXT NOT NULL,
  tracking_token UUID NOT NULL DEFAULT gen_random_uuid(),
  stream_channel_id TEXT,
  status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'active', 'completed', 'aborted', 'replaced')),
  origin_name TEXT,
  origin_lat DOUBLE PRECISION,
  origin_lng DOUBLE PRECISION,
  destination_name TEXT,
  destination_lat DOUBLE PRECISION,
  destination_lng DOUBLE PRECISION,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  aborted_at TIMESTAMPTZ,
  abort_reason TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- At most ONE active/assigned trip per consignment at any time
CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_active_per_consignment
  ON public.trips(consignment_id)
  WHERE status IN ('assigned', 'active');

CREATE INDEX IF NOT EXISTS idx_trips_driver ON public.trips(driver_id);

-- 5. Discrepancies (Normalized shortage/damage tracking)
CREATE TABLE IF NOT EXISTS public.discrepancies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_receipt_id UUID NOT NULL REFERENCES public.delivery_receipts(id) ON DELETE CASCADE,
  consignment_id UUID NOT NULL REFERENCES public.consignments(id) ON DELETE CASCADE,
  consignment_item_id UUID REFERENCES public.consignment_items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  expected_qty INTEGER NOT NULL,
  received_qty INTEGER NOT NULL,
  shortage_qty INTEGER NOT NULL DEFAULT 0,
  damage_qty INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'acknowledged', 'resolved', 'escalated')),
  resolution_notes TEXT,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_discrepancies_consignment ON public.discrepancies(consignment_id);

-- 6. Configurable Installation Stage Templates
CREATE TABLE IF NOT EXISTS public.installation_stage_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  stage_code TEXT NOT NULL,
  stage_name TEXT NOT NULL,
  sequence_order INTEGER NOT NULL DEFAULT 1,
  required_photos INTEGER NOT NULL DEFAULT 1,
  require_video BOOLEAN NOT NULL DEFAULT false,
  require_gps_within_meters INTEGER DEFAULT 50,
  require_remarks BOOLEAN NOT NULL DEFAULT true,
  require_supervisor_approval BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  entity_type TEXT,
  entity_id UUID,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, created_at DESC);

-- 8. Additive columns for idempotency & multi-pole installation support
ALTER TABLE public.consignments
  ADD COLUMN IF NOT EXISTS driver_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS eway_bill_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS loading_video_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.delivery_receipts
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.installation_tasks
  ADD COLUMN IF NOT EXISTS pole_sequence INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS stage_code TEXT,
  ADD COLUMN IF NOT EXISTS review_notes TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

ALTER TABLE public.installation_evidence
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

-- 9. Enable RLS on all new tables
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supply_package_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loading_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installation_stage_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- 10. Tenant-Isolated RLS Policies
-- Products: Admins or active members of the owning org
DROP POLICY IF EXISTS "products_select_policy" ON public.products;
CREATE POLICY "products_select_policy" ON public.products
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = products.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "products_manage_policy" ON public.products;
CREATE POLICY "products_manage_policy" ON public.products
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = products.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
        AND om.org_role IN ('owner', 'manager')
    )
  );

-- Supply Package Items: Admins or active Trader/Vendor of the supply_package
DROP POLICY IF EXISTS "supply_pkg_items_select" ON public.supply_package_items;
CREATE POLICY "supply_pkg_items_select" ON public.supply_package_items
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.supply_packages sp
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE sp.id = supply_package_items.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

-- Loading Tasks: Scoped SELECT for active Trader org, INSERT/DELETE for Trader owner/manager, UPDATE for assignee or owner/manager
DROP POLICY IF EXISTS "loading_tasks_org_access" ON public.loading_tasks;
DROP POLICY IF EXISTS "loading_tasks_select" ON public.loading_tasks;
CREATE POLICY "loading_tasks_select" ON public.loading_tasks
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = loading_tasks.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "loading_tasks_manage" ON public.loading_tasks;
CREATE POLICY "loading_tasks_manage" ON public.loading_tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = loading_tasks.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
        AND om.org_role IN ('owner', 'manager')
    )
  );

DROP POLICY IF EXISTS "loading_tasks_update" ON public.loading_tasks;
CREATE POLICY "loading_tasks_update" ON public.loading_tasks
  FOR UPDATE TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR loading_tasks.assigned_to = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = loading_tasks.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
        AND om.org_role IN ('owner', 'manager')
    )
  );

-- Discrepancies: Admin, or active Trader/Vendor of the consignment's supply package
DROP POLICY IF EXISTS "discrepancies_scoped_select" ON public.discrepancies;
CREATE POLICY "discrepancies_scoped_select" ON public.discrepancies
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE c.id = discrepancies.consignment_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "discrepancies_scoped_update" ON public.discrepancies;
CREATE POLICY "discrepancies_scoped_update" ON public.discrepancies
  FOR UPDATE TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE c.id = discrepancies.consignment_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
        AND om.org_role IN ('owner', 'manager')
    )
  );

-- Installation Stage Templates: Authenticated project participants & Admins can read; Admins manage
DROP POLICY IF EXISTS "stage_templates_select" ON public.installation_stage_templates;
CREATE POLICY "stage_templates_select" ON public.installation_stage_templates
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.project_participants pp
      JOIN public.organization_members om ON om.organization_id = pp.organization_id
      WHERE pp.project_id = installation_stage_templates.project_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "stage_templates_admin_manage" ON public.installation_stage_templates;
CREATE POLICY "stage_templates_admin_manage" ON public.installation_stage_templates
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()));

-- Trips: Admin, assigned Driver, or Trader/Vendor of the consignment's supply package
DROP POLICY IF EXISTS "trips_scoped_select" ON public.trips;
CREATE POLICY "trips_scoped_select" ON public.trips
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR trips.driver_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE c.id = trips.consignment_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

-- Notifications: Users read/update only their own notifications
DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
CREATE POLICY "notifications_own" ON public.notifications
  FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- 11. Hardened SECURITY DEFINER RPC: Transactional Dispatch Approval
CREATE OR REPLACE FUNCTION public.approve_consignment_dispatch(
  p_consignment_id UUID,
  p_driver_id UUID,
  p_vehicle_number TEXT,
  p_origin_name TEXT DEFAULT 'Dispatch Warehouse',
  p_origin_lat DOUBLE PRECISION DEFAULT NULL,
  p_origin_lng DOUBLE PRECISION DEFAULT NULL,
  p_dest_name TEXT DEFAULT 'Project Site',
  p_dest_lat DOUBLE PRECISION DEFAULT NULL,
  p_dest_lng DOUBLE PRECISION DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_existing_trip UUID;
  v_consignment RECORD;
  v_trip_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Admin role required to approve dispatch';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_trip FROM public.trips WHERE idempotency_key = p_idempotency_key;
    IF v_existing_trip IS NOT NULL THEN
      RETURN v_existing_trip;
    END IF;
  END IF;

  SELECT * INTO v_consignment FROM public.consignments WHERE id = p_consignment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consignment not found';
  END IF;

  IF v_consignment.status NOT IN ('submitted', 'resubmission_requested') THEN
    RAISE EXCEPTION 'Invalid consignment state for dispatch approval: %', v_consignment.status;
  END IF;

  UPDATE public.consignments
  SET status = 'cleared',
      driver_id = p_driver_id,
      vehicle_number = COALESCE(NULLIF(trim(p_vehicle_number), ''), vehicle_number)
  WHERE id = p_consignment_id;

  INSERT INTO public.trips (
    consignment_id, driver_id, vehicle_number, status,
    origin_name, origin_lat, origin_lng,
    destination_name, destination_lat, destination_lng,
    idempotency_key
  )
  VALUES (
    p_consignment_id, p_driver_id, COALESCE(NULLIF(trim(p_vehicle_number), ''), v_consignment.vehicle_number, 'UNASSIGNED'),
    'assigned',
    p_origin_name, p_origin_lat, p_origin_lng,
    p_dest_name, p_dest_lat, p_dest_lng,
    p_idempotency_key
  )
  RETURNING id INTO v_trip_id;

  UPDATE public.trips
  SET stream_channel_id = 'trip:' || v_trip_id::text
  WHERE id = v_trip_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor,
    'APPROVE_CONSIGNMENT_DISPATCH',
    'consignments',
    p_consignment_id,
    jsonb_build_object('trip_id', v_trip_id, 'driver_id', p_driver_id)
  );

  RETURN v_trip_id;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_consignment_dispatch(UUID, UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_consignment_dispatch(UUID, UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT) TO authenticated;

-- 12. Hardened SECURITY DEFINER RPC: Transactional Delivery Receipt & Discrepancy Creation
CREATE OR REPLACE FUNCTION public.submit_delivery_receipt(
  p_consignment_id UUID,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_existing UUID;
  v_receipt_id UUID;
  v_total_received INTEGER := 0;
  v_has_mismatch BOOLEAN := false;
  v_item JSONB;
  v_ci RECORD;
  v_rec_qty INTEGER;
  v_dmg_qty INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT (
    public.is_admin(v_actor)
    OR EXISTS (
      SELECT 1 FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om ON om.organization_id = sp.vendor_org_id
      WHERE c.id = p_consignment_id AND om.user_id = v_actor AND om.status = 'active'
    )
  ) THEN
    RAISE EXCEPTION 'Forbidden: Only assigned Vendor or Admin may submit delivery receipt';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing FROM public.delivery_receipts WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN
      RETURN v_existing;
    END IF;
  END IF;

  INSERT INTO public.delivery_receipts (
    consignment_id, received_by, received_qty, discrepancy_notes, status, idempotency_key
  )
  VALUES (
    p_consignment_id, v_actor, 0, p_notes, 'pending_verification', p_idempotency_key
  )
  RETURNING id INTO v_receipt_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
    v_rec_qty := COALESCE((v_item->>'received_qty')::int, 0);
    v_dmg_qty := COALESCE((v_item->>'damage_qty')::int, 0);
    v_total_received := v_total_received + v_rec_qty;

    SELECT * INTO v_ci FROM public.consignment_items
    WHERE id = (v_item->>'consignment_item_id')::uuid AND consignment_id = p_consignment_id;

    IF FOUND THEN
      UPDATE public.consignment_items SET received_qty = v_rec_qty WHERE id = v_ci.id;
      IF v_rec_qty < COALESCE(NULLIF(v_ci.loaded_qty, 0), v_ci.requested_qty) OR v_dmg_qty > 0 THEN
        v_has_mismatch := true;
        INSERT INTO public.discrepancies (
          delivery_receipt_id, consignment_id, consignment_item_id, item_name,
          expected_qty, received_qty, shortage_qty, damage_qty, status
        ) VALUES (
          v_receipt_id, p_consignment_id, v_ci.id, v_ci.item_name,
          COALESCE(NULLIF(v_ci.loaded_qty, 0), v_ci.requested_qty), v_rec_qty,
          GREATEST(0, COALESCE(NULLIF(v_ci.loaded_qty, 0), v_ci.requested_qty) - v_rec_qty),
          v_dmg_qty, 'open'
        );
      END IF;
    END IF;
  END LOOP;

  UPDATE public.delivery_receipts
  SET received_qty = v_total_received,
      status = CASE WHEN v_has_mismatch THEN 'discrepancy_raised' ELSE 'accepted' END
  WHERE id = v_receipt_id;

  UPDATE public.consignments
  SET status = CASE WHEN v_has_mismatch THEN 'partially_received' ELSE 'received' END
  WHERE id = p_consignment_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'SUBMIT_DELIVERY_RECEIPT', 'delivery_receipts', v_receipt_id,
    jsonb_build_object('consignment_id', p_consignment_id, 'has_mismatch', v_has_mismatch)
  );

  RETURN v_receipt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT) TO authenticated;

-- 13. Hardened SECURITY DEFINER RPC: Installation Task Review & Rework
CREATE OR REPLACE FUNCTION public.review_installation_task(
  p_task_id UUID,
  p_decision TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_task RECORD;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_decision NOT IN ('approved', 'rework_required') THEN
    RAISE EXCEPTION 'Invalid review decision: %', p_decision;
  END IF;

  SELECT t.*, s.project_id INTO v_task
  FROM public.installation_tasks t
  JOIN public.surveys s ON s.id = t.survey_id
  WHERE t.id = p_task_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Installation task not found';
  END IF;

  IF NOT (
    public.is_admin(v_actor)
    OR EXISTS (
      SELECT 1 FROM public.project_participants pp
      JOIN public.organization_members om ON om.organization_id = pp.organization_id
      WHERE pp.project_id = v_task.project_id
        AND pp.role = 'vendor'
        AND om.user_id = v_actor
        AND om.status = 'active'
        AND om.org_role IN ('owner', 'manager')
    )
  ) THEN
    RAISE EXCEPTION 'Forbidden: Only Vendor Supervisor/Owner or Admin may review installation tasks';
  END IF;

  UPDATE public.installation_tasks
  SET status = p_decision,
      review_notes = NULLIF(trim(p_notes), ''),
      reviewed_by = v_actor,
      reviewed_at = now()
  WHERE id = p_task_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'REVIEW_INSTALLATION_TASK', 'installation_tasks', p_task_id,
    jsonb_build_object('decision', p_decision, 'notes', p_notes)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_installation_task(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_installation_task(UUID, TEXT, TEXT) TO authenticated;

-- 14. Reusable 30-day Batched GPS Route History (Separate from live WebSocket fan-out)
CREATE TABLE IF NOT EXISTS public.trip_location_points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id TEXT NOT NULL DEFAULT 'solar_street_management',
  subject_type TEXT NOT NULL DEFAULT 'trip',
  subject_id UUID NOT NULL,
  trip_id UUID REFERENCES public.trips(id) ON DELETE CASCADE,
  driver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy_meters DOUBLE PRECISION,
  speed_mps DOUBLE PRECISION,
  heading DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trip_location_points_trip_time
  ON public.trip_location_points(trip_id, recorded_at ASC);
CREATE INDEX IF NOT EXISTS idx_trip_location_points_expires
  ON public.trip_location_points(expires_at);

ALTER TABLE public.trip_location_points ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "trip_location_points_select" ON public.trip_location_points;
CREATE POLICY "trip_location_points_select" ON public.trip_location_points
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR driver_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.trips t
      JOIN public.consignments c ON c.id = t.consignment_id
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om
        ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE t.id = trip_location_points.trip_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "trip_location_points_driver_insert" ON public.trip_location_points;
CREATE POLICY "trip_location_points_driver_insert" ON public.trip_location_points
  FOR INSERT TO authenticated
  WITH CHECK (
    driver_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.trips t
      WHERE t.id = trip_location_points.trip_id
        AND t.driver_id = auth.uid()
        AND t.status IN ('assigned', 'active')
    )
  );

-- Configurable tracking interval (default 50s)
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS tracking_interval_seconds INTEGER NOT NULL DEFAULT 50;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS tracking_interval_seconds INTEGER NOT NULL DEFAULT 50;

-- 15. Trip Lifecycle RPCs: start_trip, complete_trip, abort_and_replace_trip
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

  UPDATE public.trips SET status = 'active', started_at = now(), updated_at = now() WHERE id = p_trip_id;
  UPDATE public.consignments SET status = 'in_transit' WHERE id = v_trip.consignment_id AND status = 'cleared';

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'START_TRIP', 'trips', p_trip_id, jsonb_build_object('consignment_id', v_trip.consignment_id));
END;
$$;

REVOKE ALL ON FUNCTION public.start_trip(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_trip(UUID) TO authenticated;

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
  UPDATE public.trips SET status = 'completed', completed_at = now(), updated_at = now() WHERE id = p_trip_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'COMPLETE_TRIP', 'trips', p_trip_id, jsonb_build_object('consignment_id', v_trip.consignment_id));
END;
$$;

REVOKE ALL ON FUNCTION public.complete_trip(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_trip(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.abort_trip_and_replace(
  p_trip_id UUID,
  p_reason TEXT,
  p_new_driver_id UUID DEFAULT NULL,
  p_new_vehicle_number TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_trip RECORD;
  v_new_trip_id UUID;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Admin role required to abort and replace trip';
  END IF;

  SELECT * INTO v_trip FROM public.trips WHERE id = p_trip_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found'; END IF;
  IF v_trip.status NOT IN ('assigned', 'active') THEN
    RAISE EXCEPTION 'Only assigned or active trips can be aborted';
  END IF;

  UPDATE public.trips
  SET status = 'aborted',
      aborted_at = now(),
      abort_reason = NULLIF(trim(p_reason), ''),
      updated_at = now()
  WHERE id = p_trip_id;

  IF p_new_driver_id IS NOT NULL THEN
    INSERT INTO public.trips (
      consignment_id, driver_id, vehicle_number, status,
      origin_name, origin_lat, origin_lng,
      destination_name, destination_lat, destination_lng
    ) VALUES (
      v_trip.consignment_id, p_new_driver_id,
      COALESCE(NULLIF(trim(p_new_vehicle_number), ''), v_trip.vehicle_number),
      'assigned',
      v_trip.origin_name, v_trip.origin_lat, v_trip.origin_lng,
      v_trip.destination_name, v_trip.destination_lat, v_trip.destination_lng
    )
    RETURNING id INTO v_new_trip_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'ABORT_TRIP', 'trips', p_trip_id,
    jsonb_build_object('reason', p_reason, 'replacement_trip_id', v_new_trip_id)
  );

  RETURN v_new_trip_id;
END;
$$;

REVOKE ALL ON FUNCTION public.abort_trip_and_replace(UUID, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.abort_trip_and_replace(UUID, TEXT, UUID, TEXT) TO authenticated;

-- 16. 30-day Retention Cleanup Function
CREATE OR REPLACE FUNCTION public.cleanup_expired_trip_locations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  DELETE FROM public.trip_location_points WHERE expires_at < now();
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_trip_locations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_trip_locations() TO service_role;

-- 17. Member-scoped SELECT/INSERT/UPDATE RLS on existing core partner tables
DROP POLICY IF EXISTS "organizations_member_select" ON public.organizations;
CREATE POLICY "organizations_member_select" ON public.organizations
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = organizations.id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "project_participants_member_select" ON public.project_participants;
CREATE POLICY "project_participants_member_select" ON public.project_participants
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = project_participants.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "supply_packages_member_select" ON public.supply_packages;
CREATE POLICY "supply_packages_member_select" ON public.supply_packages
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id IN (supply_packages.trader_org_id, supply_packages.vendor_org_id)
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "consignments_trader_write" ON public.consignments;
CREATE POLICY "consignments_trader_write" ON public.consignments
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.supply_packages sp
      JOIN public.organization_members om ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE sp.id = consignments.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  )
  WITH CHECK (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.supply_packages sp
      JOIN public.organization_members om ON om.organization_id = sp.trader_org_id
      WHERE sp.id = consignments.supply_package_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "consignment_items_member_access" ON public.consignment_items;
CREATE POLICY "consignment_items_member_access" ON public.consignment_items
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE c.id = consignment_items.consignment_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

-- 18. Explicit Table Grants for authenticated & service_role (required alongside RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.products,
  public.supply_package_items,
  public.loading_tasks,
  public.trips,
  public.discrepancies,
  public.installation_stage_templates,
  public.notifications,
  public.trip_location_points
TO authenticated, service_role;
