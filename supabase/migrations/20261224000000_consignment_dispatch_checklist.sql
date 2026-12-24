-- Option B: Pre-Dispatch Verification Checklist
-- Trader uploads 4 mandatory photos during Warehouse Loading;
-- Admin visually verifies and ticks all 4 checkboxes before approving dispatch.

ALTER TABLE public.consignments
  ADD COLUMN IF NOT EXISTS dispatch_checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS admin_verified_by UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS admin_verified_at TIMESTAMPTZ;
