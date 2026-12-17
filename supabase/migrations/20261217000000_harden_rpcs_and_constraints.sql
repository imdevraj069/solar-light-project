-- ============================================================================
-- Phase 1 & Phase 3 Migration: Hardened RPCs, Unique Idempotency,
-- Per-Trip Checkpoints, Product Traceability, and Project Technical BOM
-- ============================================================================

-- 1. Product traceability & verified quantity on consignment_items
ALTER TABLE public.consignment_items
  ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_qty INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_consignment_items_product ON public.consignment_items(product_id);

-- 2. Per-trip checkpoints on driver_checkpoints
ALTER TABLE public.driver_checkpoints
  ADD COLUMN IF NOT EXISTS trip_id UUID REFERENCES public.trips(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_driver_checkpoints_trip ON public.driver_checkpoints(trip_id, sequence_order);

DROP POLICY IF EXISTS "driver_checkpoints_trip_scoped_select" ON public.driver_checkpoints;
CREATE POLICY "driver_checkpoints_trip_scoped_select" ON public.driver_checkpoints
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR driver_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.trips t
      JOIN public.consignments c ON c.id = t.consignment_id
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE t.id = driver_checkpoints.trip_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

-- 3. Deduplicate any legacy idempotency keys safely before adding unique indexes
WITH dup_rec AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY idempotency_key ORDER BY created_at ASC) AS rn
  FROM public.delivery_receipts WHERE idempotency_key IS NOT NULL
)
UPDATE public.delivery_receipts SET idempotency_key = NULL
WHERE id IN (SELECT id FROM dup_rec WHERE rn > 1);

WITH dup_ev AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY idempotency_key ORDER BY created_at ASC) AS rn
  FROM public.installation_evidence WHERE idempotency_key IS NOT NULL
)
UPDATE public.installation_evidence SET idempotency_key = NULL
WHERE id IN (SELECT id FROM dup_ev WHERE rn > 1);

CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_receipts_idempotency
  ON public.delivery_receipts(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_installation_evidence_idempotency
  ON public.installation_evidence(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 4. Project Technical BOM (Approved Solar Street Specifications)
CREATE TABLE IF NOT EXISTS public.project_bom_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  component_type TEXT NOT NULL,
  approved_model TEXT NOT NULL,
  specification TEXT NOT NULL,
  qty_per_pole INTEGER NOT NULL CHECK (qty_per_pole > 0),
  total_project_qty INTEGER NOT NULL CHECK (total_project_qty > 0),
  warranty_months INTEGER NOT NULL DEFAULT 60,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_bom_project ON public.project_bom_items(project_id);
ALTER TABLE public.project_bom_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "project_bom_select" ON public.project_bom_items;
CREATE POLICY "project_bom_select" ON public.project_bom_items
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.project_participants pp
      JOIN public.organization_members om ON om.organization_id = pp.organization_id
      WHERE pp.project_id = project_bom_items.project_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "project_bom_admin_manage" ON public.project_bom_items;
CREATE POLICY "project_bom_admin_manage" ON public.project_bom_items
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_bom_items TO authenticated, service_role;

-- 5. Hardened approve_consignment_dispatch (validates driver, eway bill, loaded items, and creates Trip + Checkpoints atomically)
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
  v_driver_ok BOOLEAN;
  v_loaded_count INTEGER;
  v_trip_id UUID;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Admin role required to approve dispatch';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_trip FROM public.trips WHERE idempotency_key = p_idempotency_key;
    IF v_existing_trip IS NOT NULL THEN RETURN v_existing_trip; END IF;
  END IF;

  -- Validate driver has active driver role and active profile
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = p_driver_id AND p.status = 'active'
      AND ur.role = 'driver' AND ur.status = 'active'
  ) INTO v_driver_ok;
  IF NOT v_driver_ok THEN
    RAISE EXCEPTION 'Invalid or inactive driver: %', p_driver_id;
  END IF;

  SELECT * INTO v_consignment FROM public.consignments WHERE id = p_consignment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Consignment not found'; END IF;

  IF v_consignment.status NOT IN ('submitted', 'resubmission_requested') THEN
    RAISE EXCEPTION 'Invalid consignment state for dispatch approval: %', v_consignment.status;
  END IF;

  IF COALESCE(NULLIF(trim(v_consignment.eway_bill_no), ''), v_consignment.eway_bill_drive_id) IS NULL THEN
    RAISE EXCEPTION 'Dispatch blocked: E-way bill number or document is required';
  END IF;

  SELECT count(*) INTO v_loaded_count
  FROM public.consignment_items
  WHERE consignment_id = p_consignment_id AND COALESCE(loaded_qty, 0) > 0;
  IF v_loaded_count = 0 THEN
    RAISE EXCEPTION 'Dispatch blocked: at least one consignment item must have loaded_qty > 0';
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

  UPDATE public.trips SET stream_channel_id = 'trip:' || v_trip_id::text WHERE id = v_trip_id;

  -- Atomically create Origin and Destination checkpoints for this Trip
  INSERT INTO public.driver_checkpoints (driver_id, trip_id, name, latitude, longitude, sequence_order, is_origin, is_destination)
  VALUES
    (p_driver_id, v_trip_id, COALESCE(p_origin_name, 'Origin'), COALESCE(p_origin_lat, 25.4358), COALESCE(p_origin_lng, 81.8463), 1, true, false),
    (p_driver_id, v_trip_id, COALESCE(p_dest_name, 'Destination'), COALESCE(p_dest_lat, 25.4358), COALESCE(p_dest_lng, 81.8463), 2, false, true);

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'APPROVE_CONSIGNMENT_DISPATCH', 'consignments', p_consignment_id,
    jsonb_build_object('trip_id', v_trip_id, 'driver_id', p_driver_id, 'previous_status', v_consignment.status, 'new_status', 'cleared')
  );

  RETURN v_trip_id;
END;
$$;

-- 6. Hardened submit_delivery_receipt (rejects empty, duplicate, negative, or invalid item IDs)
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
  v_item_id UUID;
  v_seen_ids UUID[] := '{}';
  v_rec_qty INTEGER;
  v_dmg_qty INTEGER;
  v_expected INTEGER;
  v_prev_status TEXT;
  v_new_status TEXT;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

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
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Delivery receipt must include at least one item';
  END IF;

  SELECT status INTO v_prev_status FROM public.consignments WHERE id = p_consignment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Consignment not found'; END IF;

  INSERT INTO public.delivery_receipts (
    consignment_id, received_by, received_qty, discrepancy_notes, status, idempotency_key
  )
  VALUES (
    p_consignment_id, v_actor, 0, p_notes, 'pending_verification', p_idempotency_key
  )
  RETURNING id INTO v_receipt_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_id := (v_item->>'consignment_item_id')::uuid;
    IF v_item_id = ANY(v_seen_ids) THEN
      RAISE EXCEPTION 'Duplicate consignment_item_id in receipt: %', v_item_id;
    END IF;
    v_seen_ids := array_append(v_seen_ids, v_item_id);

    v_rec_qty := COALESCE((v_item->>'received_qty')::int, -1);
    v_dmg_qty := COALESCE((v_item->>'damage_qty')::int, 0);
    IF v_rec_qty < 0 OR v_dmg_qty < 0 THEN
      RAISE EXCEPTION 'Quantities cannot be negative (item %)', v_item_id;
    END IF;

    SELECT * INTO v_ci FROM public.consignment_items
    WHERE id = v_item_id AND consignment_id = p_consignment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid consignment_item_id % for consignment %', v_item_id, p_consignment_id;
    END IF;

    v_expected := COALESCE(NULLIF(v_ci.loaded_qty, 0), v_ci.requested_qty);
    IF v_rec_qty + v_dmg_qty > v_expected * 2 THEN
      RAISE EXCEPTION 'Received + damaged quantity exceeds permitted limit for item %', v_item_id;
    END IF;

    v_total_received := v_total_received + v_rec_qty;
    UPDATE public.consignment_items SET received_qty = v_rec_qty WHERE id = v_ci.id;

    IF v_rec_qty < v_expected OR v_dmg_qty > 0 THEN
      v_has_mismatch := true;
      INSERT INTO public.discrepancies (
        delivery_receipt_id, consignment_id, consignment_item_id, item_name,
        expected_qty, received_qty, shortage_qty, damage_qty, status
      ) VALUES (
        v_receipt_id, p_consignment_id, v_ci.id, v_ci.item_name,
        v_expected, v_rec_qty, GREATEST(0, v_expected - v_rec_qty), v_dmg_qty, 'open'
      );
    END IF;
  END LOOP;

  v_new_status := CASE WHEN v_has_mismatch THEN 'partially_received' ELSE 'received' END;

  UPDATE public.delivery_receipts
  SET received_qty = v_total_received,
      status = CASE WHEN v_has_mismatch THEN 'discrepancy_raised' ELSE 'accepted' END
  WHERE id = v_receipt_id;

  UPDATE public.consignments SET status = v_new_status WHERE id = p_consignment_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'SUBMIT_DELIVERY_RECEIPT', 'delivery_receipts', v_receipt_id,
    jsonb_build_object('consignment_id', p_consignment_id, 'previous_status', v_prev_status, 'new_status', v_new_status, 'has_mismatch', v_has_mismatch)
  );

  RETURN v_receipt_id;
END;
$$;

-- 7. Hardened review_installation_task (requires submitted_for_review + uploaded evidence)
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
  v_ev_count INTEGER;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_decision NOT IN ('approved', 'rework_required') THEN
    RAISE EXCEPTION 'Invalid review decision: %', p_decision;
  END IF;

  SELECT t.*, s.project_id INTO v_task
  FROM public.installation_tasks t
  JOIN public.surveys s ON s.id = t.survey_id
  WHERE t.id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Installation task not found'; END IF;

  IF v_task.status <> 'submitted_for_review' THEN
    RAISE EXCEPTION 'Task must be submitted_for_review before review (current: %)', v_task.status;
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

  IF p_decision = 'approved' THEN
    SELECT count(*) INTO v_ev_count
    FROM public.installation_evidence
    WHERE task_id = p_task_id AND drive_file_id IS NOT NULL AND drive_file_id <> '';
    IF v_ev_count = 0 THEN
      RAISE EXCEPTION 'Cannot approve task without finalized Drive evidence';
    END IF;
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
    jsonb_build_object('previous_status', v_task.status, 'new_status', p_decision, 'reason', p_notes)
  );
END;
$$;

-- 8. Hardened abort_trip_and_replace (validates replacement driver role + idempotency)
CREATE OR REPLACE FUNCTION public.abort_trip_and_replace(
  p_trip_id UUID,
  p_reason TEXT,
  p_new_driver_id UUID DEFAULT NULL,
  p_new_vehicle_number TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_trip RECORD;
  v_driver_ok BOOLEAN;
  v_new_trip_id UUID;
  v_existing UUID;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Admin role required to abort and replace trip';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing FROM public.trips WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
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
    SELECT EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.user_roles ur ON ur.user_id = p.id
      WHERE p.id = p_new_driver_id AND p.status = 'active'
        AND ur.role = 'driver' AND ur.status = 'active'
    ) INTO v_driver_ok;
    IF NOT v_driver_ok THEN
      RAISE EXCEPTION 'Invalid or inactive replacement driver: %', p_new_driver_id;
    END IF;

    INSERT INTO public.trips (
      consignment_id, driver_id, vehicle_number, status,
      origin_name, origin_lat, origin_lng,
      destination_name, destination_lat, destination_lng,
      idempotency_key
    ) VALUES (
      v_trip.consignment_id, p_new_driver_id,
      COALESCE(NULLIF(trim(p_new_vehicle_number), ''), v_trip.vehicle_number),
      'assigned',
      v_trip.origin_name, v_trip.origin_lat, v_trip.origin_lng,
      v_trip.destination_name, v_trip.destination_lat, v_trip.destination_lng,
      p_idempotency_key
    )
    RETURNING id INTO v_new_trip_id;

    INSERT INTO public.driver_checkpoints (driver_id, trip_id, name, latitude, longitude, sequence_order, is_origin, is_destination)
    VALUES
      (p_new_driver_id, v_new_trip_id, COALESCE(v_trip.origin_name, 'Origin'), COALESCE(v_trip.origin_lat, 25.4358), COALESCE(v_trip.origin_lng, 81.8463), 1, true, false),
      (p_new_driver_id, v_new_trip_id, COALESCE(v_trip.destination_name, 'Destination'), COALESCE(v_trip.destination_lat, 25.4358), COALESCE(v_trip.destination_lng, 81.8463), 2, false, true);
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'ABORT_TRIP', 'trips', p_trip_id,
    jsonb_build_object('previous_status', v_trip.status, 'new_status', 'aborted', 'reason', p_reason, 'replacement_trip_id', v_new_trip_id)
  );

  RETURN v_new_trip_id;
END;
$$;
