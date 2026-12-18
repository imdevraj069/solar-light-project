-- ============================================================================
-- Upfront Consignment Creation ('in_progress') & Parallel Step Delegation
-- ============================================================================

-- 1. Ensure consignments.status allows 'in_progress'
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.consignments'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%status%';
  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.consignments DROP CONSTRAINT %I', v_constraint);
  END IF;
END $$;

ALTER TABLE public.consignments
  ADD CONSTRAINT consignments_status_check
  CHECK (status IN (
    'draft', 'in_progress', 'submitted', 'resubmission_requested',
    'rejected', 'cleared', 'in_transit', 'received', 'partially_received', 'disputed'
  ));

-- 2. Create public.consignment_steps for parallel per-step delegation
CREATE TABLE IF NOT EXISTS public.consignment_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consignment_id UUID NOT NULL REFERENCES public.consignments(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL CHECK (step_key IN ('products', 'eway_bill', 'driver', 'vehicle', 'loading_video')),
  step_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed')),
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  step_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (consignment_id, step_key)
);

CREATE INDEX IF NOT EXISTS idx_consignment_steps_consignment ON public.consignment_steps(consignment_id);
CREATE INDEX IF NOT EXISTS idx_consignment_steps_assigned ON public.consignment_steps(assigned_to, status);

ALTER TABLE public.consignment_steps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "consignment_steps_org_access" ON public.consignment_steps;
CREATE POLICY "consignment_steps_org_access" ON public.consignment_steps
  FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om ON om.organization_id = sp.trader_org_id
      WHERE c.id = consignment_steps.consignment_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  )
  WITH CHECK (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.consignments c
      JOIN public.supply_packages sp ON sp.id = c.supply_package_id
      JOIN public.organization_members om ON om.organization_id = sp.trader_org_id
      WHERE c.id = consignment_steps.consignment_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.consignment_steps TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
