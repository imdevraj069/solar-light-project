-- ============================================================================
-- Milestone 1: Operational Alignment Schema (Additive, Preserves Delivery Receipts)
-- ============================================================================

-- 1. PM Delegation & Vehicle-Specific Loading
ALTER TABLE public.consignments
  ADD COLUMN IF NOT EXISTS project_manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS trader_approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS trader_approved_at TIMESTAMPTZ;

ALTER TABLE public.loading_tasks
  ADD COLUMN IF NOT EXISTS vehicle_label TEXT,
  ADD COLUMN IF NOT EXISTS trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL;

-- 2. Allow Multi-Vehicle Splits on Same Consignment (Truck 1 & Truck 2 concurrently)
ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS external_tracking_provider TEXT,
  ADD COLUMN IF NOT EXISTS external_tracking_url TEXT;

DROP INDEX IF EXISTS public.idx_trips_one_active_per_consignment;
CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_active_per_consignment_vehicle
  ON public.trips(consignment_id, vehicle_number)
  WHERE status IN ('assigned', 'active');

-- 3. Trip Item Allocations (Exact Vehicle-Wise Quantity Split)
CREATE TABLE IF NOT EXISTS public.trip_item_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  consignment_item_id UUID NOT NULL REFERENCES public.consignment_items(id) ON DELETE CASCADE,
  allocated_qty INTEGER NOT NULL CHECK (allocated_qty > 0),
  loaded_qty INTEGER NOT NULL DEFAULT 0 CHECK (loaded_qty >= 0),
  loaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  loaded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (trip_id, consignment_item_id)
);

CREATE INDEX IF NOT EXISTS idx_trip_allocations_trip ON public.trip_item_allocations(trip_id);
CREATE INDEX IF NOT EXISTS idx_trip_allocations_item ON public.trip_item_allocations(consignment_item_id);

-- Over-allocation guard: SUM(allocated_qty) across all non-aborted trips <= requested_qty
CREATE OR REPLACE FUNCTION public.check_trip_item_allocation_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_requested INTEGER;
  v_total_allocated INTEGER;
BEGIN
  SELECT requested_qty INTO v_requested
  FROM public.consignment_items WHERE id = NEW.consignment_item_id;

  SELECT COALESCE(SUM(tia.allocated_qty), 0) INTO v_total_allocated
  FROM public.trip_item_allocations tia
  JOIN public.trips t ON t.id = tia.trip_id
  WHERE tia.consignment_item_id = NEW.consignment_item_id
    AND tia.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
    AND t.status <> 'aborted';

  IF (v_total_allocated + NEW.allocated_qty) > v_requested THEN
    RAISE EXCEPTION 'Over-allocation blocked: total allocated (%) exceeds requested (%)',
      (v_total_allocated + NEW.allocated_qty), v_requested;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_trip_item_allocation_limit ON public.trip_item_allocations;
CREATE TRIGGER trg_check_trip_item_allocation_limit
  BEFORE INSERT OR UPDATE ON public.trip_item_allocations
  FOR EACH ROW EXECUTE FUNCTION public.check_trip_item_allocation_limit();

-- 4. Unlimited Multi-Document E-Way Bills
CREATE TABLE IF NOT EXISTS public.eway_bill_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  consignment_id UUID REFERENCES public.consignments(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_number TEXT,
  drive_file_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_eway_docs_project ON public.eway_bill_documents(project_id);
CREATE INDEX IF NOT EXISTS idx_eway_docs_consignment ON public.eway_bill_documents(consignment_id);

-- 5. Central Vendor Warehouse Auditable Stock Ledger
CREATE TABLE IF NOT EXISTS public.warehouse_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  vendor_org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('receipt_in', 'cluster_out', 'adjustment')),
  quantity_delta INTEGER NOT NULL,
  reference_type TEXT,
  reference_id UUID,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_warehouse_ledger_project_vendor
  ON public.warehouse_ledger(project_id, vendor_org_id, created_at DESC);

-- 6. Warehouse-to-Cluster Distribution Plans & Ground Arrival Quantities
CREATE TABLE IF NOT EXISTS public.cluster_distributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  cluster_id UUID REFERENCES public.clusters(id) ON DELETE SET NULL,
  cluster_name TEXT NOT NULL,
  vendor_org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'arrived', 'partial')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cluster_distribution_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  distribution_id UUID NOT NULL REFERENCES public.cluster_distributions(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Nos',
  planned_qty INTEGER NOT NULL CHECK (planned_qty > 0),
  actual_arrived_qty INTEGER,
  confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cluster_dist_project ON public.cluster_distributions(project_id, vendor_org_id);
CREATE INDEX IF NOT EXISTS idx_cluster_dist_items_dist ON public.cluster_distribution_items(distribution_id);

-- 7. Vendor-Configured Dynamic Installation Task Definitions (Non-Blocking Stages)
CREATE TABLE IF NOT EXISTS public.installation_task_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  vendor_org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  stage_code TEXT NOT NULL,
  stage_name TEXT NOT NULL,
  sequence_order INTEGER NOT NULL DEFAULT 1,
  required_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  checklist_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_photos INTEGER NOT NULL DEFAULT 1,
  require_video BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_install_defs_project_vendor
  ON public.installation_task_definitions(project_id, vendor_org_id, sequence_order);

ALTER TABLE public.installation_tasks
  ADD COLUMN IF NOT EXISTS definition_id UUID REFERENCES public.installation_task_definitions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS form_responses JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS checklist_responses JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- 8. Enable RLS & Grants on All New Tables
ALTER TABLE public.trip_item_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eway_bill_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cluster_distributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cluster_distribution_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installation_task_definitions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.trip_item_allocations,
  public.eway_bill_documents,
  public.warehouse_ledger,
  public.cluster_distributions,
  public.cluster_distribution_items,
  public.installation_task_definitions
TO authenticated, service_role;

-- 9. Tenant-Isolated RLS Policies
DROP POLICY IF EXISTS "trip_allocations_scoped_access" ON public.trip_item_allocations;
CREATE POLICY "trip_allocations_scoped_access" ON public.trip_item_allocations
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.trips t
      JOIN public.consignments c ON c.id = t.consignment_id
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om ON om.organization_id IN (sp.trader_org_id, sp.vendor_org_id)
      WHERE t.id = trip_item_allocations.trip_id
        AND om.user_id = auth.uid() AND om.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.trips t
      WHERE t.id = trip_item_allocations.trip_id AND t.driver_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "eway_docs_project_org_access" ON public.eway_bill_documents;
CREATE POLICY "eway_docs_project_org_access" ON public.eway_bill_documents
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.project_participants pp
      JOIN public.organization_members om ON om.organization_id = pp.organization_id
      WHERE pp.project_id = eway_bill_documents.project_id
        AND om.user_id = auth.uid() AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "warehouse_ledger_vendor_access" ON public.warehouse_ledger;
CREATE POLICY "warehouse_ledger_vendor_access" ON public.warehouse_ledger
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = warehouse_ledger.vendor_org_id
        AND om.user_id = auth.uid() AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "cluster_dist_vendor_access" ON public.cluster_distributions;
CREATE POLICY "cluster_dist_vendor_access" ON public.cluster_distributions
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR assigned_to = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = cluster_distributions.vendor_org_id
        AND om.user_id = auth.uid() AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "cluster_dist_items_access" ON public.cluster_distribution_items;
CREATE POLICY "cluster_dist_items_access" ON public.cluster_distribution_items
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.cluster_distributions cd
      LEFT JOIN public.organization_members om ON om.organization_id = cd.vendor_org_id AND om.user_id = auth.uid() AND om.status = 'active'
      WHERE cd.id = cluster_distribution_items.distribution_id
        AND (cd.assigned_to = auth.uid() OR om.user_id IS NOT NULL)
    )
  );

DROP POLICY IF EXISTS "install_defs_vendor_access" ON public.installation_task_definitions;
CREATE POLICY "install_defs_vendor_access" ON public.installation_task_definitions
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = installation_task_definitions.vendor_org_id
        AND om.user_id = auth.uid() AND om.status = 'active'
    )
  );
