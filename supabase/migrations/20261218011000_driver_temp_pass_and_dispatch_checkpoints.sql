-- ============================================================================
-- Driver Temp Password & Consignment Dispatch Inheriting Driver Checkpoints
-- ============================================================================

-- 1. Visible temporary password on driver_tracking for Admin sharing
ALTER TABLE public.driver_tracking
  ADD COLUMN IF NOT EXISTS temp_password TEXT;

-- 2. Update approve_consignment_dispatch to inherit Driver's configured Origin/Destination
CREATE OR REPLACE FUNCTION public.approve_consignment_dispatch(
  p_consignment_id UUID,
  p_driver_id UUID,
  p_vehicle_number TEXT DEFAULT NULL,
  p_origin_name TEXT DEFAULT NULL,
  p_origin_lat DOUBLE PRECISION DEFAULT NULL,
  p_origin_lng DOUBLE PRECISION DEFAULT NULL,
  p_dest_name TEXT DEFAULT NULL,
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
  v_existing UUID;
  v_consignment RECORD;
  v_trip_id UUID;
  v_driver_ok BOOLEAN;
  v_loaded_count INTEGER;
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

  IF v_consignment.status NOT IN ('submitted', 'in_progress', 'resubmission_requested', 'cleared') THEN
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

  -- Inherit Origin & Destination from Driver's configured checkpoints if not explicitly passed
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
    consignment_id, driver_id, vehicle_number, status,
    origin_name, origin_lat, origin_lng,
    destination_name, destination_lat, destination_lng,
    idempotency_key
  )
  VALUES (
    p_consignment_id, p_driver_id, COALESCE(NULLIF(trim(p_vehicle_number), ''), v_consignment.vehicle_number, 'UNASSIGNED'),
    'assigned',
    v_o_name, v_o_lat, v_o_lng,
    v_d_name, v_d_lat, v_d_lng,
    p_idempotency_key
  )
  RETURNING id INTO v_trip_id;

  UPDATE public.trips SET stream_channel_id = 'trip:' || v_trip_id::text WHERE id = v_trip_id;

  -- Copy Driver's configured checkpoints (Origin, Intermediate, Destination) onto this Trip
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
