-- ============================================================================
-- Milestone 3: Trader Driver Provisioning & Multi-Vehicle Trip Dispatch
-- ============================================================================

-- 1. Create or finalize independent vehicle trips for a Trader-approved consignment
CREATE OR REPLACE FUNCTION public.create_vehicle_trips_for_consignment(
  p_consignment_id UUID,
  p_trips JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_trader_org_id UUID;
  v_cons_status TEXT;
  v_elem JSONB;
  v_trip_id UUID;
  v_driver_id UUID;
  v_vehicle_no TEXT;
  v_vehicle_label TEXT;
  v_ext_provider TEXT;
  v_ext_url TEXT;
  v_origin_name TEXT;
  v_origin_lat DOUBLE PRECISION;
  v_origin_lng DOUBLE PRECISION;
  v_dest_name TEXT;
  v_dest_lat DOUBLE PRECISION;
  v_dest_lng DOUBLE PRECISION;
  v_driver_ok BOOLEAN;
  v_cp_count INTEGER;
  v_trip_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_trips IS NULL OR jsonb_typeof(p_trips) <> 'array' OR jsonb_array_length(p_trips) = 0 THEN
    RAISE EXCEPTION 'At least one vehicle trip payload is required';
  END IF;

  SELECT sp.trader_org_id, c.status
  INTO v_trader_org_id, v_cons_status
  FROM public.consignments c
  JOIN public.supply_packages sp ON sp.id = c.supply_package_id
  WHERE c.id = p_consignment_id
  FOR UPDATE OF c;

  IF v_trader_org_id IS NULL THEN
    RAISE EXCEPTION 'Consignment not found';
  END IF;

  IF NOT (
    EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = v_trader_org_id
        AND om.user_id = v_actor
        AND om.org_role IN ('owner', 'manager')
        AND om.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = v_actor AND ur.role IN ('admin', 'superadmin') AND ur.status = 'active'
    )
  ) THEN
    RAISE EXCEPTION 'Forbidden: only Trader leadership or Admin can dispatch vehicle trips';
  END IF;

  IF v_cons_status NOT IN ('cleared', 'in_transit') THEN
    RAISE EXCEPTION 'Consignment must be Trader-approved (cleared) before dispatching trips (current: %)', v_cons_status;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_trips)
  LOOP
    v_trip_id := NULLIF(trim(COALESCE(v_elem->>'trip_id', '')), '')::UUID;
    v_driver_id := (v_elem->>'driver_id')::UUID;
    v_vehicle_no := NULLIF(trim(COALESCE(v_elem->>'vehicle_number', '')), '');
    v_vehicle_label := NULLIF(trim(COALESCE(v_elem->>'vehicle_label', '')), '');
    v_ext_provider := NULLIF(trim(COALESCE(v_elem->>'external_tracking_provider', '')), '');
    v_ext_url := NULLIF(trim(COALESCE(v_elem->>'external_tracking_url', '')), '');
    v_origin_name := COALESCE(NULLIF(trim(v_elem->>'origin_name'), ''), 'Warehouse Origin');
    v_origin_lat := COALESCE((v_elem->>'origin_lat')::DOUBLE PRECISION, 25.4358);
    v_origin_lng := COALESCE((v_elem->>'origin_lng')::DOUBLE PRECISION, 81.8463);
    v_dest_name := COALESCE(NULLIF(trim(v_elem->>'destination_name'), ''), 'Project Site Destination');
    v_dest_lat := COALESCE((v_elem->>'destination_lat')::DOUBLE PRECISION, 25.4358);
    v_dest_lng := COALESCE((v_elem->>'destination_lng')::DOUBLE PRECISION, 81.8463);

    IF v_driver_id IS NULL OR v_vehicle_no IS NULL THEN
      RAISE EXCEPTION 'Each trip requires driver_id and vehicle_number';
    END IF;

    IF v_ext_url IS NOT NULL AND v_ext_url !~* '^https://' THEN
      RAISE EXCEPTION 'External tracking URL must start with https://';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.user_roles ur ON ur.user_id = p.id
      WHERE p.id = v_driver_id
        AND p.status = 'active'
        AND ur.role = 'driver'
        AND ur.status = 'active'
    ) INTO v_driver_ok;

    IF NOT v_driver_ok THEN
      RAISE EXCEPTION 'Invalid or inactive driver: %', v_driver_id;
    END IF;

    IF v_trip_id IS NOT NULL THEN
      UPDATE public.trips
      SET driver_id = v_driver_id,
          vehicle_number = v_vehicle_no,
          vehicle_label = COALESCE(v_vehicle_label, vehicle_label),
          status = CASE WHEN status = 'planned' THEN 'assigned' ELSE status END,
          origin_name = v_origin_name,
          origin_lat = v_origin_lat,
          origin_lng = v_origin_lng,
          destination_name = v_dest_name,
          destination_lat = v_dest_lat,
          destination_lng = v_dest_lng,
          external_tracking_provider = v_ext_provider,
          external_tracking_url = v_ext_url,
          stream_channel_id = 'trip:' || v_trip_id::TEXT,
          updated_at = now()
      WHERE id = v_trip_id AND consignment_id = p_consignment_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Planned trip % not found on consignment %', v_trip_id, p_consignment_id;
      END IF;
    ELSE
      INSERT INTO public.trips (
        consignment_id, driver_id, vehicle_number, vehicle_label, status,
        origin_name, origin_lat, origin_lng,
        destination_name, destination_lat, destination_lng,
        external_tracking_provider, external_tracking_url
      ) VALUES (
        p_consignment_id, v_driver_id, v_vehicle_no, v_vehicle_label, 'assigned',
        v_origin_name, v_origin_lat, v_origin_lng,
        v_dest_name, v_dest_lat, v_dest_lng,
        v_ext_provider, v_ext_url
      )
      RETURNING id INTO v_trip_id;

      UPDATE public.trips
      SET stream_channel_id = 'trip:' || v_trip_id::TEXT
      WHERE id = v_trip_id;
    END IF;

    -- Idempotently create Origin & Destination checkpoints for this Trip
    SELECT COUNT(*) INTO v_cp_count
    FROM public.driver_checkpoints
    WHERE trip_id = v_trip_id;

    IF v_cp_count = 0 THEN
      INSERT INTO public.driver_checkpoints (driver_id, trip_id, name, latitude, longitude, sequence_order, is_origin, is_destination)
      VALUES
        (v_driver_id, v_trip_id, v_origin_name, v_origin_lat, v_origin_lng, 1, true, false),
        (v_driver_id, v_trip_id, v_dest_name, v_dest_lat, v_dest_lng, 2, false, true);
    END IF;

    v_trip_ids := array_append(v_trip_ids, v_trip_id);
  END LOOP;

  IF v_cons_status = 'cleared' THEN
    UPDATE public.consignments
    SET status = 'in_transit',
        updated_at = now()
    WHERE id = p_consignment_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor,
    'create_vehicle_trips_for_consignment',
    'consignment',
    p_consignment_id::TEXT,
    jsonb_build_object('trip_ids', v_trip_ids, 'trip_count', array_length(v_trip_ids, 1))
  );

  RETURN jsonb_build_object(
    'success', true,
    'consignment_id', p_consignment_id,
    'trip_ids', to_jsonb(v_trip_ids)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_vehicle_trips_for_consignment(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_vehicle_trips_for_consignment(UUID, JSONB) TO authenticated, service_role;
