-- ============================================================================
-- Milestone 4: Warehouse Ledger Credit on Delivery Receipt + Cluster Distribution RPCs
-- ============================================================================

-- 1. Optional unloading evidence link on delivery_receipts
ALTER TABLE public.delivery_receipts
  ADD COLUMN IF NOT EXISTS evidence_drive_id TEXT;

-- 2. Extend submit_delivery_receipt to atomically credit warehouse_ledger ('receipt_in')
-- Preserves 4-arg signature compatibility while supporting optional p_evidence_drive_id
DROP FUNCTION IF EXISTS public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.submit_delivery_receipt(
  p_consignment_id UUID,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_evidence_drive_id TEXT DEFAULT NULL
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
  v_project_id UUID;
  v_vendor_org_id UUID;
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
    consignment_id, received_by, received_qty, discrepancy_notes, status, idempotency_key, evidence_drive_id
  )
  VALUES (
    p_consignment_id, v_actor, 0, p_notes, 'pending_verification', p_idempotency_key, p_evidence_drive_id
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

    -- Atomically credit Central Vendor Warehouse Ledger for verified physical receipt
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

  v_new_status := CASE WHEN v_has_mismatch THEN 'partially_received' ELSE 'received' END;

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
      'previous_status', v_prev_status,
      'new_status', v_new_status,
      'has_mismatch', v_has_mismatch,
      'warehouse_credited_qty', v_total_received
    )
  );

  RETURN v_receipt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_delivery_receipt(UUID, JSONB, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 3. Create Warehouse-to-Cluster Distribution Plan RPC
CREATE OR REPLACE FUNCTION public.create_cluster_distribution(
  p_project_id UUID,
  p_cluster_name TEXT,
  p_assigned_to UUID DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_cluster_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_vendor_org_id UUID;
  v_dist_id UUID;
  v_elem JSONB;
  v_item_name TEXT;
  v_unit TEXT;
  v_qty INTEGER;
  v_prod_id UUID;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cluster distribution requires at least one item';
  END IF;

  SELECT om.organization_id INTO v_vendor_org_id
  FROM public.organization_members om
  JOIN public.organizations o ON o.id = om.organization_id
  JOIN public.project_participants pp ON pp.organization_id = om.organization_id AND pp.project_id = p_project_id
  WHERE om.user_id = v_actor
    AND om.status = 'active'
    AND o.type = 'vendor'
    AND om.org_role IN ('owner', 'manager')
  LIMIT 1;

  IF v_vendor_org_id IS NULL AND public.is_admin(v_actor) THEN
    SELECT sp.vendor_org_id INTO v_vendor_org_id
    FROM public.supply_packages sp
    WHERE sp.project_id = p_project_id AND sp.status = 'active'
    LIMIT 1;
  END IF;

  IF v_vendor_org_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active Vendor leadership membership for project required';
  END IF;

  INSERT INTO public.cluster_distributions (
    project_id, cluster_id, cluster_name, vendor_org_id, assigned_to, status, created_by
  ) VALUES (
    p_project_id, p_cluster_id, trim(p_cluster_name), v_vendor_org_id, p_assigned_to, 'pending', v_actor
  ) RETURNING id INTO v_dist_id;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_name := NULLIF(trim(COALESCE(v_elem->>'item_name', '')), '');
    v_unit := COALESCE(NULLIF(trim(v_elem->>'unit'), ''), 'Nos');
    v_qty := COALESCE((v_elem->>'planned_qty')::INTEGER, 0);
    v_prod_id := NULLIF(trim(COALESCE(v_elem->>'product_id', '')), '')::UUID;

    IF v_item_name IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Each distribution item requires item_name and planned_qty > 0';
    END IF;

    INSERT INTO public.cluster_distribution_items (
      distribution_id, product_id, item_name, unit, planned_qty
    ) VALUES (
      v_dist_id, v_prod_id, v_item_name, v_unit, v_qty
    );

    INSERT INTO public.warehouse_ledger (
      project_id, vendor_org_id, product_id, item_name, movement_type,
      quantity_delta, reference_type, reference_id, actor_id, notes
    ) VALUES (
      p_project_id, v_vendor_org_id, v_prod_id, v_item_name, 'cluster_out',
      -v_qty, 'cluster_distribution', v_dist_id, v_actor,
      'Allocated to cluster: ' || trim(p_cluster_name)
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'CREATE_CLUSTER_DISTRIBUTION', 'cluster_distributions', v_dist_id,
    jsonb_build_object('project_id', p_project_id, 'cluster_name', trim(p_cluster_name))
  );

  RETURN v_dist_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_cluster_distribution(UUID, TEXT, UUID, JSONB, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_cluster_distribution(UUID, TEXT, UUID, JSONB, UUID) TO authenticated, service_role;

-- 4. Ground Team / Installer Records Actual Arrival Quantities (preserves planned_qty for variance)
CREATE OR REPLACE FUNCTION public.record_cluster_arrival(
  p_distribution_id UUID,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_dist RECORD;
  v_elem JSONB;
  v_item_id UUID;
  v_arrived INTEGER;
  v_remarks TEXT;
  v_has_variance BOOLEAN := false;
  v_new_status TEXT;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_dist FROM public.cluster_distributions WHERE id = p_distribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cluster distribution not found'; END IF;

  IF NOT (
    public.is_admin(v_actor)
    OR v_dist.assigned_to = v_actor
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = v_dist.vendor_org_id
        AND om.user_id = v_actor
        AND om.status = 'active'
    )
  ) THEN
    RAISE EXCEPTION 'Forbidden: not authorized to confirm arrival for this cluster distribution';
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_id := (v_elem->>'distribution_item_id')::UUID;
    v_arrived := COALESCE((v_elem->>'actual_arrived_qty')::INTEGER, -1);
    v_remarks := NULLIF(trim(COALESCE(v_elem->>'remarks', '')), '');

    IF v_arrived < 0 THEN
      RAISE EXCEPTION 'actual_arrived_qty cannot be negative';
    END IF;

    UPDATE public.cluster_distribution_items
    SET actual_arrived_qty = v_arrived,
        confirmed_by = v_actor,
        confirmed_at = now(),
        remarks = COALESCE(v_remarks, remarks)
    WHERE id = v_item_id AND distribution_id = p_distribution_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Distribution item % not found', v_item_id;
    END IF;
  END LOOP;

  SELECT EXISTS (
    SELECT 1 FROM public.cluster_distribution_items
    WHERE distribution_id = p_distribution_id
      AND (actual_arrived_qty IS NULL OR actual_arrived_qty <> planned_qty)
  ) INTO v_has_variance;

  v_new_status := CASE WHEN v_has_variance THEN 'partial' ELSE 'arrived' END;

  UPDATE public.cluster_distributions
  SET status = v_new_status,
      updated_at = now()
  WHERE id = p_distribution_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor, 'RECORD_CLUSTER_ARRIVAL', 'cluster_distributions', p_distribution_id,
    jsonb_build_object('status', v_new_status, 'has_variance', v_has_variance)
  );

  RETURN jsonb_build_object('success', true, 'distribution_id', p_distribution_id, 'status', v_new_status);
END;
$$;

REVOKE ALL ON FUNCTION public.record_cluster_arrival(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_cluster_arrival(UUID, JSONB) TO authenticated, service_role;
