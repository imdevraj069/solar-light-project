-- Additive columns for dynamic multi-branch route checkpoints (Common / Route A / Route B)
ALTER TABLE public.driver_checkpoints
  ADD COLUMN IF NOT EXISTS branch_group TEXT,
  ADD COLUMN IF NOT EXISTS is_skipped BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_driver_checkpoints_trip_branch
  ON public.driver_checkpoints (trip_id, branch_group);
