-- ============================================================================
-- Milestone 2: Trader Team Provisioning, PM Delegation, Vehicle Splits & Single Trader Approval
-- ============================================================================

-- 1. Project-level Team Assignments (multi-project org member scoping)
CREATE TABLE IF NOT EXISTS public.project_team_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_role TEXT NOT NULL DEFAULT 'staff' CHECK (assigned_role IN ('owner', 'manager', 'staff')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_pta_project_org ON public.project_team_assignments(project_id, organization_id);
CREATE INDEX IF NOT EXISTS idx_pta_user ON public.project_team_assignments(user_id);

ALTER TABLE public.project_team_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pta_select_org ON public.project_team_assignments;
CREATE POLICY pta_select_org ON public.project_team_assignments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role IN ('admin', 'superadmin') AND ur.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = project_team_assignments.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS pta_manage_owner ON public.project_team_assignments;
CREATE POLICY pta_manage_owner ON public.project_team_assignments
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role IN ('admin', 'superadmin') AND ur.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = project_team_assignments.organization_id
        AND om.user_id = auth.uid()
        AND om.org_role IN ('owner', 'manager')
        AND om.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role IN ('admin', 'superadmin') AND ur.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = project_team_assignments.organization_id
        AND om.user_id = auth.uid()
        AND om.org_role IN ('owner', 'manager')
        AND om.status = 'active'
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_team_assignments TO authenticated, service_role;

-- 2. Allow planned vehicle splits on trips before driver assignment (Milestone 2 -> Milestone 3)
ALTER TABLE public.trips
  ALTER COLUMN driver_id DROP NOT NULL;

ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS vehicle_label TEXT;

DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.trips'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%status%';
  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.trips DROP CONSTRAINT %I', v_constraint);
  END IF;
END $$;

ALTER TABLE public.trips
  ADD CONSTRAINT trips_status_check
  CHECK (status IN ('planned', 'assigned', 'active', 'completed', 'aborted', 'replaced'));

DROP INDEX IF EXISTS public.idx_trips_one_active_per_consignment_vehicle;
CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_active_per_consignment_vehicle
  ON public.trips(consignment_id, vehicle_number)
  WHERE status IN ('planned', 'assigned', 'active');

-- 3. Optional item link on loading_tasks
ALTER TABLE public.loading_tasks
  ADD COLUMN IF NOT EXISTS consignment_item_id UUID REFERENCES public.consignment_items(id) ON DELETE SET NULL;

-- 4. PM Submit Consignment Loading RPC
CREATE OR REPLACE FUNCTION public.pm_submit_consignment_loading(p_consignment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_trader_org_id UUID;
  v_pm_id UUID;
  v_status TEXT;
  v_total_tasks INTEGER;
  v_incomplete_tasks INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT sp.trader_org_id, c.project_manager_id, c.status
  INTO v_trader_org_id, v_pm_id, v_status
  FROM public.consignments c
  JOIN public.supply_packages sp ON sp.id = c.supply_package_id
  WHERE c.id = p_consignment_id;

  IF v_trader_org_id IS NULL THEN
    RAISE EXCEPTION 'Consignment not found';
  END IF;

  IF NOT (
    v_pm_id = v_actor
    OR EXISTS (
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
    RAISE EXCEPTION 'Forbidden: only assigned Project Manager or Trader leadership can submit loading';
  END IF;

  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE status NOT IN ('loaded', 'verified'))
  INTO v_total_tasks, v_incomplete_tasks
  FROM public.loading_tasks
  WHERE consignment_id = p_consignment_id;

  IF v_total_tasks = 0 THEN
    RAISE EXCEPTION 'Cannot submit loading: at least one loading task must exist';
  END IF;

  IF v_incomplete_tasks > 0 THEN
    RAISE EXCEPTION 'Cannot submit loading: % loading task(s) are not yet marked loaded', v_incomplete_tasks;
  END IF;

  UPDATE public.consignments
  SET status = 'submitted',
      updated_at = now()
  WHERE id = p_consignment_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor,
    'pm_submit_consignment_loading',
    'consignment',
    p_consignment_id::TEXT,
    jsonb_build_object('previous_status', v_status, 'new_status', 'submitted', 'total_tasks', v_total_tasks)
  );

  RETURN jsonb_build_object('success', true, 'consignment_id', p_consignment_id, 'status', 'submitted', 'total_tasks', v_total_tasks);
END;
$$;

REVOKE ALL ON FUNCTION public.pm_submit_consignment_loading(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pm_submit_consignment_loading(UUID) TO authenticated, service_role;

-- 5. Single Final Trader Approval RPC (no routine Admin bottleneck per employee checkbox)
CREATE OR REPLACE FUNCTION public.trader_approve_loading(p_consignment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_trader_org_id UUID;
  v_status TEXT;
  v_total_tasks INTEGER;
  v_incomplete_tasks INTEGER;
  v_verified_count INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT sp.trader_org_id, c.status
  INTO v_trader_org_id, v_status
  FROM public.consignments c
  JOIN public.supply_packages sp ON sp.id = c.supply_package_id
  WHERE c.id = p_consignment_id;

  IF v_trader_org_id IS NULL THEN
    RAISE EXCEPTION 'Consignment not found';
  END IF;

  IF NOT (
    EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = v_trader_org_id
        AND om.user_id = v_actor
        AND om.org_role = 'owner'
        AND om.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = v_actor AND ur.role IN ('admin', 'superadmin') AND ur.status = 'active'
    )
  ) THEN
    RAISE EXCEPTION 'Forbidden: only the active Trader Owner can give final loading approval';
  END IF;

  IF v_status NOT IN ('submitted', 'resubmission_requested') THEN
    RAISE EXCEPTION 'Consignment must be submitted by PM before Trader approval (current: %)', v_status;
  END IF;

  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE status NOT IN ('loaded', 'verified'))
  INTO v_total_tasks, v_incomplete_tasks
  FROM public.loading_tasks
  WHERE consignment_id = p_consignment_id;

  IF v_total_tasks = 0 THEN
    RAISE EXCEPTION 'Cannot approve: no loading tasks recorded';
  END IF;

  IF v_incomplete_tasks > 0 THEN
    RAISE EXCEPTION 'Cannot approve: % loading task(s) are still incomplete', v_incomplete_tasks;
  END IF;

  UPDATE public.loading_tasks
  SET status = 'verified',
      verified_by = v_actor,
      verified_at = now(),
      updated_at = now()
  WHERE consignment_id = p_consignment_id
    AND status = 'loaded';

  GET DIAGNOSTICS v_verified_count = ROW_COUNT;

  UPDATE public.consignments
  SET status = 'cleared',
      trader_approved_by = v_actor,
      trader_approved_at = now(),
      updated_at = now()
  WHERE id = p_consignment_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor,
    'trader_approve_loading',
    'consignment',
    p_consignment_id::TEXT,
    jsonb_build_object(
      'previous_status', v_status,
      'new_status', 'cleared',
      'verified_tasks', v_verified_count
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'consignment_id', p_consignment_id,
    'status', 'cleared',
    'verified_tasks', v_verified_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trader_approve_loading(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.trader_approve_loading(UUID) TO authenticated, service_role;
