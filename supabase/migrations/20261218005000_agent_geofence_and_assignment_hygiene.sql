-- ============================================================================
-- Agent Single-Active-Project Guardrail & Future Geofence Coordinates
-- ============================================================================

ALTER TABLE public.project_agents
  ADD COLUMN IF NOT EXISTS assigned_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS assigned_longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS geofence_radius_km DOUBLE PRECISION;

-- Guarantee at DB level that an Agent has at most 1 active project at a time
DROP INDEX IF EXISTS public.idx_project_agents_one_active_per_agent;
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_agents_one_active_per_agent
  ON public.project_agents(agent_id)
  WHERE status = 'active';
