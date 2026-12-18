-- ============================================================================
-- Unified Shipments, Sequential Consignment Steps & Per-Shipment Loading/Receipts
-- ============================================================================

-- 1. Extend public.trips with Shipment sequence & full Vehicle/Driver/Loading parity
ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS shipment_number INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS vehicle_type TEXT,
  ADD COLUMN IF NOT EXISTS capacity_tons NUMERIC,
  ADD COLUMN IF NOT EXISTS vehicle_photo_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS driver_dl_no TEXT,
  ADD COLUMN IF NOT EXISTS driver_dl_expiry DATE,
  ADD COLUMN IF NOT EXISTS driver_dl_photo_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS loading_video_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS loading_remarks TEXT;

WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY consignment_id ORDER BY created_at ASC) AS rn
  FROM public.trips
)
UPDATE public.trips t
SET shipment_number = ranked.rn
FROM ranked
WHERE t.id = ranked.id;

-- Allow same physical vehicle to be scheduled for multiple return shipments on one consignment,
-- while guaranteeing unique active shipment numbers and at most 1 currently in-transit active trip per vehicle.
DROP INDEX IF EXISTS public.idx_trips_one_active_per_consignment_vehicle;
DROP INDEX IF EXISTS public.idx_trips_one_active_per_consignment;

CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_consignment_shipment_num
  ON public.trips(consignment_id, shipment_number)
  WHERE status NOT IN ('aborted', 'replaced');

CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_in_transit_per_vehicle
  ON public.trips(vehicle_number)
  WHERE status = 'active' AND vehicle_number <> 'UNASSIGNED';

-- 2. Track received_qty per shipment allocation & trip_id on delivery_receipts
ALTER TABLE public.trip_item_allocations
  ADD COLUMN IF NOT EXISTS received_qty INTEGER NOT NULL DEFAULT 0 CHECK (received_qty >= 0);

ALTER TABLE public.delivery_receipts
  ADD COLUMN IF NOT EXISTS trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_receipts_trip ON public.delivery_receipts(trip_id);

-- 3. Expand consignment_steps.step_key constraint for unified sequential steps while preserving legacy rows
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.consignment_steps'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%step_key%';
  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.consignment_steps DROP CONSTRAINT %I', v_constraint);
  END IF;
END $$;

ALTER TABLE public.consignment_steps
  ADD CONSTRAINT consignment_steps_step_key_check
  CHECK (step_key IN ('products', 'shipments', 'loading', 'eway_bill', 'driver', 'vehicle', 'loading_video'));

-- 4. Atomic Loading Task Evidence & Quantity Rollup RPC (used by Web & Flutter)
CREATE OR REPLACE FUNCTION public.submit_loading_task_evidence(
  p_task_id UUID,
  p_video_drive_id TEXT,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_remarks TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_task RECORD;
  v_org_role TEXT;
  v_elem JSONB;
  v_ci_id UUID;
  v_loaded_qty INTEGER;
  v_total_task_loaded INTEGER := 0;
  v_pending_tasks INTEGER := 0;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_video_drive_id IS NULL OR length(trim(p_video_drive_id)) = 0 THEN
    RAISE EXCEPTION 'Loading video Google Drive file ID is required';
  END IF;

  SELECT * INTO v_task FROM public.loading_tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loading task not found';
  END IF;

  SELECT om.org_role INTO v_org_role
  FROM public.organization_members om
  WHERE om.organization_id = v_task.organization_id
    AND om.user_id = v_actor
    AND om.status = 'active'
  LIMIT 1;

  IF v_org_role IS NULL AND NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: you do not belong to this Trader organization';
  END IF;

  IF v_org_role = 'staff' AND v_task.assigned_to IS NOT NULL AND v_task.assigned_to <> v_actor THEN
    RAISE EXCEPTION 'Forbidden: this loading task is assigned to another team member';
  END IF;

  -- Update trip_item_allocations if shipment-level item breakdown is passed
  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) > 0 THEN
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
      v_ci_id := (v_elem->>'consignment_item_id')::UUID;
      v_loaded_qty := GREATEST(0, COALESCE((v_elem->>'loaded_qty')::INTEGER, 0));
      v_total_task_loaded := v_total_task_loaded + v_loaded_qty;

      IF v_task.trip_id IS NOT NULL THEN
        UPDATE public.trip_item_allocations
        SET loaded_qty = v_loaded_qty,
            loaded_by = v_actor,
            loaded_at = v_now
        WHERE trip_id = v_task.trip_id
          AND consignment_item_id = v_ci_id;
      END IF;
    END LOOP;
  ELSIF v_task.trip_id IS NOT NULL AND v_task.consignment_item_id IS NOT NULL THEN
    v_total_task_loaded := COALESCE(v_task.loaded_qty, 0);
  END IF;

  UPDATE public.loading_tasks
  SET status = 'loaded',
      drive_file_id = trim(p_video_drive_id),
      remarks = NULLIF(trim(COALESCE(p_remarks, '')), ''),
      loaded_qty = CASE WHEN v_total_task_loaded > 0 THEN v_total_task_loaded ELSE loaded_qty END,
      updated_at = v_now
  WHERE id = p_task_id;

  IF v_task.trip_id IS NOT NULL THEN
    UPDATE public.trips
    SET loading_video_drive_id = trim(p_video_drive_id),
        loading_remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), loading_remarks),
        updated_at = v_now
    WHERE id = v_task.trip_id;
  END IF;

  -- Roll up consignment_items.loaded_qty across all active/planned shipments
  UPDATE public.consignment_items ci
  SET loaded_qty = COALESCE((
    SELECT SUM(tia.loaded_qty)
    FROM public.trip_item_allocations tia
    JOIN public.trips t ON t.id = tia.trip_id
    WHERE tia.consignment_item_id = ci.id
      AND t.status NOT IN ('aborted', 'replaced')
  ), ci.loaded_qty)
  WHERE ci.consignment_id = v_task.consignment_id;

  UPDATE public.consignments
  SET loading_video_drive_id = COALESCE(loading_video_drive_id, trim(p_video_drive_id)),
      updated_at = v_now
  WHERE id = v_task.consignment_id;

  -- Mark consignment_steps 'loading' completed when all loading_tasks on consignment are loaded/verified
  SELECT COUNT(*) INTO v_pending_tasks
  FROM public.loading_tasks
  WHERE consignment_id = v_task.consignment_id
    AND status NOT IN ('loaded', 'verified');

  IF v_pending_tasks = 0 THEN
    UPDATE public.consignment_steps
    SET status = 'completed',
        completed_by = v_actor,
        completed_at = v_now,
        step_data = jsonb_build_object(
          'videoAssetId', trim(p_video_drive_id),
          'recordedAt', v_now,
          'remarks', COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), 'All shipments loaded')
        ),
        updated_at = v_now
    WHERE consignment_id = v_task.consignment_id
      AND step_key IN ('loading', 'loading_video');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'task_id', p_task_id,
    'consignment_id', v_task.consignment_id,
    'pending_tasks', v_pending_tasks
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_loading_task_evidence(UUID, TEXT, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_loading_task_evidence(UUID, TEXT, JSONB, TEXT) TO authenticated, service_role;

-- 5. Upgrade approve_consignment_dispatch to activate all Trader-planned shipment trips + checkpoints
DROP FUNCTION IF EXISTS public.approve_consignment_dispatch(UUID, UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT);

CREATE OR REPLACE FUNCTION public.approve_consignment_dispatch(
  p_consignment_id UUID,
  p_driver_id UUID DEFAULT NULL,
  p_vehicle_number TEXT DEFAULT NULL,
  p_origin_name TEXT DEFAULT NULL,
  p_origin_lat DOUBLE PRECISION DEFAULT NULL,
  p_origin_lng DOUBLE PRECISION DEFAULT NULL,
  p_dest_name TEXT DEFAULT NULL,
  p_dest_lat DOUBLE PRECISION DEFAULT NULL,
  p_dest_lng DOUBLE PRECISION DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_driver_overrides JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_existing UUID;
  v_consignment RECORD;
  v_trip_id UUID;
  v_first_trip_id UUID;
  v_first_driver_id UUID;
  v_driver_ok BOOLEAN;
  v_loaded_count INTEGER;
  v_eway_count INTEGER := 0;
  v_planned_count INTEGER := 0;
  v_planned RECORD;
  v_eff_driver UUID;
  v_o_name TEXT;
  v_o_lat DOUBLE PRECISION;
  v_o_lng DOUBLE PRECISION;
  v_d_name TEXT;
  v_d_lat DOUBLE PRECISION;
  v_d_lng DOUBLE PRECISION;
  v_cp RECORD;
  v_copied INTEGER := 0;
BEGIN
  IF v_actor IS NULL OR NOT public.is_admin(v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Admin access required';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing FROM public.trips WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
  END IF;

  SELECT * INTO v_consignment FROM public.consignments WHERE id = p_consignment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Consignment not found'; END IF;

  IF v_consignment.status NOT IN ('submitted', 'in_progress', 'resubmission_requested', 'cleared') THEN
    RAISE EXCEPTION 'Invalid consignment state for dispatch approval: %', v_consignment.status;
  END IF;

  SELECT COUNT(*) INTO v_eway_count
  FROM public.eway_bill_documents
  WHERE consignment_id = p_consignment_id;

  IF v_eway_count = 0
     AND COALESCE(NULLIF(trim(v_consignment.eway_bill_no), ''), v_consignment.eway_bill_drive_id) IS NULL THEN
    RAISE EXCEPTION 'Dispatch blocked: E-way bill number or document is required';
  END IF;

  SELECT count(*) INTO v_loaded_count
  FROM public.consignment_items
  WHERE consignment_id = p_consignment_id AND COALESCE(loaded_qty, 0) > 0;
  IF v_loaded_count = 0 THEN
    RAISE EXCEPTION 'Dispatch blocked: at least one consignment item must have loaded_qty > 0';
  END IF;

  -- Check if Trader already planned shipment trips
  SELECT COUNT(*) INTO v_planned_count
  FROM public.trips
  WHERE consignment_id = p_consignment_id
    AND status IN ('planned', 'assigned');

  IF v_planned_count > 0 THEN
    FOR v_planned IN
      SELECT * FROM public.trips
      WHERE consignment_id = p_consignment_id
        AND status IN ('planned', 'assigned')
      ORDER BY shipment_number ASC, created_at ASC
    LOOP
      v_eff_driver := COALESCE(
        NULLIF(trim(COALESCE(p_driver_overrides->>(v_planned.id::TEXT), '')), '')::UUID,
        v_planned.driver_id,
        p_driver_id
      );

      IF v_eff_driver IS NULL THEN
        RAISE EXCEPTION 'Driver is required for Shipment #% (%)', v_planned.shipment_number, v_planned.vehicle_number;
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.id
        WHERE p.id = v_eff_driver AND p.status = 'active'
          AND ur.role = 'driver' AND ur.status = 'active'
      ) INTO v_driver_ok;
      IF NOT v_driver_ok THEN
        RAISE EXCEPTION 'Invalid or inactive driver for Shipment #%: %', v_planned.shipment_number, v_eff_driver;
      END IF;

      v_o_name := NULL; v_o_lat := NULL; v_o_lng := NULL;
      v_d_name := NULL; v_d_lat := NULL; v_d_lng := NULL;

      SELECT name, latitude, longitude INTO v_o_name, v_o_lat, v_o_lng
      FROM public.driver_checkpoints
      WHERE driver_id = v_eff_driver AND trip_id IS NULL AND is_origin = true
      ORDER BY sequence_order ASC LIMIT 1;

      SELECT name, latitude, longitude INTO v_d_name, v_d_lat, v_d_lng
      FROM public.driver_checkpoints
      WHERE driver_id = v_eff_driver AND trip_id IS NULL AND is_destination = true
      ORDER BY sequence_order DESC LIMIT 1;

      v_o_name := COALESCE(NULLIF(trim(v_planned.origin_name), ''), NULLIF(trim(p_origin_name), ''), v_o_name, 'Origin');
      v_o_lat := COALESCE(v_planned.origin_lat, p_origin_lat, v_o_lat, 25.4358);
      v_o_lng := COALESCE(v_planned.origin_lng, p_origin_lng, v_o_lng, 81.8463);
      v_d_name := COALESCE(NULLIF(trim(v_planned.destination_name), ''), NULLIF(trim(p_dest_name), ''), v_d_name, 'Destination');
      v_d_lat := COALESCE(v_planned.destination_lat, p_dest_lat, v_d_lat, 25.4358);
      v_d_lng := COALESCE(v_planned.destination_lng, p_dest_lng, v_d_lng, 81.8463);

      UPDATE public.trips
      SET driver_id = v_eff_driver,
          status = CASE WHEN status = 'planned' THEN 'assigned' ELSE status END,
          stream_channel_id = 'trip:' || v_planned.id::TEXT,
          origin_name = v_o_name,
          origin_lat = v_o_lat,
          origin_lng = v_o_lng,
          destination_name = v_d_name,
          destination_lat = v_d_lat,
          destination_lng = v_d_lng,
          idempotency_key = CASE WHEN v_first_trip_id IS NULL THEN COALESCE(idempotency_key, p_idempotency_key) ELSE idempotency_key END,
          updated_at = now()
      WHERE id = v_planned.id;

      -- Ensure trip checkpoints exist
      IF NOT EXISTS (SELECT 1 FROM public.driver_checkpoints WHERE trip_id = v_planned.id) THEN
        v_copied := 0;
        FOR v_cp IN
          SELECT * FROM public.driver_checkpoints
          WHERE driver_id = v_eff_driver AND trip_id IS NULL
          ORDER BY sequence_order ASC
        LOOP
          INSERT INTO public.driver_checkpoints (
            driver_id, trip_id, name, latitude, longitude, sequence_order, is_origin, is_destination
          ) VALUES (
            v_eff_driver, v_planned.id, v_cp.name, v_cp.latitude, v_cp.longitude,
            v_cp.sequence_order, v_cp.is_origin, v_cp.is_destination
          );
          v_copied := v_copied + 1;
        END LOOP;

        IF v_copied = 0 THEN
          INSERT INTO public.driver_checkpoints (driver_id, trip_id, name, latitude, longitude, sequence_order, is_origin, is_destination)
          VALUES
            (v_eff_driver, v_planned.id, v_o_name, v_o_lat, v_o_lng, 1, true, false),
            (v_eff_driver, v_planned.id, v_d_name, v_d_lat, v_d_lng, 2, false, true);
        END IF;
      END IF;

      IF v_first_trip_id IS NULL THEN
        v_first_trip_id := v_planned.id;
        v_first_driver_id := v_eff_driver;
      END IF;
    END LOOP;

    UPDATE public.consignments
    SET status = 'cleared',
        driver_id = COALESCE(driver_id, v_first_driver_id),
        updated_at = now()
    WHERE id = p_consignment_id;

    INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      v_actor, 'APPROVE_CONSIGNMENT_DISPATCH', 'consignments', p_consignment_id,
      jsonb_build_object('trip_id', v_first_trip_id, 'shipments_activated', v_planned_count, 'previous_status', v_consignment.status, 'new_status', 'cleared')
    );

    RETURN v_first_trip_id;
  END IF;

  -- Legacy single-trip fallback when no planned trips exist
  IF p_driver_id IS NULL THEN
    RAISE EXCEPTION 'Driver is required when no planned shipments exist';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = p_driver_id AND p.status = 'active'
      AND ur.role = 'driver' AND ur.status = 'active'
  ) INTO v_driver_ok;
  IF NOT v_driver_ok THEN
    RAISE EXCEPTION 'Invalid or inactive driver: %', p_driver_id;
  END IF;

  SELECT name, latitude, longitude INTO v_o_name, v_o_lat, v_o_lng
  FROM public.driver_checkpoints
  WHERE driver_id = p_driver_id AND trip_id IS NULL AND is_origin = true
  ORDER BY sequence_order ASC LIMIT 1;

  SELECT name, latitude, longitude INTO v_d_name, v_d_lat, v_d_lng
  FROM public.driver_checkpoints
  WHERE driver_id = p_driver_id AND trip_id IS NULL AND is_destination = true
  ORDER BY sequence_order DESC LIMIT 1;

  v_o_name := COALESCE(NULLIF(trim(p_origin_name), ''), v_o_name, 'Origin');
  v_o_lat := COALESCE(p_origin_lat, v_o_lat, 25.4358);
  v_o_lng := COALESCE(p_origin_lng, v_o_lng, 81.8463);
  v_d_name := COALESCE(NULLIF(trim(p_dest_name), ''), v_d_name, 'Destination');
  v_d_lat := COALESCE(p_dest_lat, v_d_lat, 25.4358);
  v_d_lng := COALESCE(p_dest_lng, v_d_lng, 81.8463);

  UPDATE public.consignments
  SET status = 'cleared',
      driver_id = p_driver_id,
      vehicle_number = COALESCE(NULLIF(trim(p_vehicle_number), ''), vehicle_number),
      updated_at = now()
  WHERE id = p_consignment_id;

  INSERT INTO public.trips (
    consignment_id, shipment_number, driver_id, vehicle_number, status,
    origin_name, origin_lat, origin_lng,
    destination_name, destination_lat, destination_lng,
    idempotency_key
  )
  VALUES (
    p_consignment_id, 1, p_driver_id, COALESCE(NULLIF(trim(p_vehicle_number), ''), v_consignment.vehicle_number, 'UNASSIGNED'),
    'assigned',
    v_o_name, v_o_lat, v_o_lng,
    v_d_name, v_d_lat, v_d_lng,
    p_idempotency_key
  )
  RETURNING id INTO v_trip_id;

  UPDATE public.trips SET stream_channel_id = 'trip:' || v_trip_id::text WHERE id = v_trip_id;

  FOR v_cp IN
    SELECT * FROM public.driver_checkpoints
    WHERE driver_id = p_driver_id AND trip_id IS NULL
    ORDER BY sequence_order ASC
  LOOP
    INSERT INTO public.driver_checkpoints (
      driver_id, trip_id, name, latitude, longitude, sequence_order, is_origin, is_destination
    ) VALUES (
      p_driver_id, v_trip_id, v_cp.name, v_cp.latitude, v_cp.longitude,
      v_cp.sequence_order, v_cp.is_origin, v_cp.is_destination
    );
    v_copied := v_copied + 1;
  END LOOP;

  IF v_copied = 0 THEN
    INSERT INTO public.driver_checkpoints (driver_id, trip_id, name, latitude, longitude, sequence_order, is_origin, is_destination)
    VALUES
      (p_driver_id, v_trip_id, v_o_name, v_o_lat, v_o_lng, 1, true, false),
      (p_driver_id, v_trip_id, v_d_name, v_d_lat, v_d_lng, 2, false, true);
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'APPROVE_CONSIGNMENT_DISPATCH', 'consignments', p_consignment_id,
    jsonb_build_object('trip_id', v_trip_id, 'driver_id', p_driver_id, 'previous_status', v_consignment.status, 'new_status', 'cleared')
  );

  RETURN v_trip_id;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_consignment_dispatch(UUID, UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_consignment_dispatch(UUID, UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, JSONB) TO authenticated, service_role;

-- 6. Upgrade submit_delivery_receipt to support per-shipment receipts (p_trip_id) without false shortages
DROP FUNCTION IF EXISTS public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.submit_delivery_receipt(
  p_consignment_id UUID,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_evidence_drive_id TEXT DEFAULT NULL,
  p_trip_id UUID DEFAULT NULL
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
  v_alloc RECORD;
  v_item_id UUID;
  v_seen_ids UUID[] := '{}';
  v_rec_qty INTEGER;
  v_dmg_qty INTEGER;
  v_expected INTEGER;
  v_prev_status TEXT;
  v_new_status TEXT;
  v_project_id UUID;
  v_vendor_org_id UUID;
  v_remaining_trips INTEGER := 0;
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

  SELECT c.status, sp.project_id, sp.vendor_org_id
  INTO v_prev_status, v_project_id, v_vendor_org_id
  FROM public.consignments c
  JOIN public.supply_packages sp ON sp.id = c.supply_package_id
  WHERE c.id = p_consignment_id
  FOR UPDATE OF c;

  IF NOT FOUND THEN RAISE EXCEPTION 'Consignment not found'; END IF;

  INSERT INTO public.delivery_receipts (
    consignment_id, trip_id, received_by, received_qty, discrepancy_notes, status, idempotency_key, evidence_drive_id
  )
  VALUES (
    p_consignment_id, p_trip_id, v_actor, 0, p_notes, 'pending_verification', p_idempotency_key, p_evidence_drive_id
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

    IF p_trip_id IS NOT NULL THEN
      SELECT * INTO v_alloc FROM public.trip_item_allocations
      WHERE trip_id = p_trip_id AND consignment_item_id = v_ci.id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Item % is not allocated to trip %', v_item_id, p_trip_id;
      END IF;
      v_expected := COALESCE(NULLIF(v_alloc.loaded_qty, 0), v_alloc.allocated_qty);
    ELSE
      v_expected := COALESCE(NULLIF(v_ci.loaded_qty, 0), v_ci.requested_qty);
    END IF;

    IF v_rec_qty + v_dmg_qty > v_expected * 2 THEN
      RAISE EXCEPTION 'Received + damaged quantity exceeds permitted limit for item %', v_item_id;
    END IF;

    v_total_received := v_total_received + v_rec_qty;

    IF p_trip_id IS NOT NULL THEN
      UPDATE public.trip_item_allocations
      SET received_qty = v_rec_qty
      WHERE id = v_alloc.id;

      UPDATE public.consignment_items
      SET received_qty = COALESCE((
        SELECT SUM(tia.received_qty)
        FROM public.trip_item_allocations tia
        JOIN public.trips t ON t.id = tia.trip_id
        WHERE tia.consignment_item_id = v_ci.id
          AND t.status NOT IN ('aborted', 'replaced')
      ), 0)
      WHERE id = v_ci.id;
    ELSE
      UPDATE public.consignment_items SET received_qty = v_rec_qty WHERE id = v_ci.id;
    END IF;

    IF v_rec_qty > 0 THEN
      INSERT INTO public.warehouse_ledger (
        project_id, vendor_org_id, product_id, item_name, movement_type,
        quantity_delta, reference_type, reference_id, actor_id, notes
      ) VALUES (
        v_project_id, v_vendor_org_id, v_ci.product_id, v_ci.item_name, 'receipt_in',
        v_rec_qty, 'delivery_receipt', v_receipt_id, v_actor,
        COALESCE(NULLIF(trim(p_notes), ''), 'Verified physical receipt at central Vendor warehouse')
      );
    END IF;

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

  IF p_trip_id IS NOT NULL THEN
    UPDATE public.trips
    SET status = 'completed',
        completed_at = COALESCE(completed_at, now()),
        updated_at = now()
    WHERE id = p_trip_id AND consignment_id = p_consignment_id;
  END IF;

  SELECT COUNT(*) INTO v_remaining_trips
  FROM public.trips
  WHERE consignment_id = p_consignment_id
    AND status IN ('planned', 'assigned', 'active');

  v_new_status := CASE
    WHEN v_remaining_trips > 0 OR v_has_mismatch THEN 'partially_received'
    ELSE 'received'
  END;

  UPDATE public.delivery_receipts
  SET received_qty = v_total_received,
      status = CASE WHEN v_has_mismatch THEN 'discrepancy_raised' ELSE 'accepted' END
  WHERE id = v_receipt_id;

  UPDATE public.consignments SET status = v_new_status WHERE id = p_consignment_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'SUBMIT_DELIVERY_RECEIPT', 'delivery_receipts', v_receipt_id,
    jsonb_build_object(
      'consignment_id', p_consignment_id,
      'trip_id', p_trip_id,
      'previous_status', v_prev_status,
      'new_status', v_new_status,
      'has_mismatch', v_has_mismatch,
      'remaining_trips', v_remaining_trips,
      'warehouse_credited_qty', v_total_received
    )
  );

  RETURN v_receipt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
