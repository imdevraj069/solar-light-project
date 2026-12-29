-- 20261229_survey_agent_app.sql
-- Additive schema for SuryaSangam Survey App (APK #2 - field flavor)

CREATE TABLE IF NOT EXISTS public.agent_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES public.profiles(id),
  project_id UUID NOT NULL REFERENCES public.projects(id),
  status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'ended')) DEFAULT 'active',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  start_lat DOUBLE PRECISION,
  start_lng DOUBLE PRECISION,
  end_lat DOUBLE PRECISION,
  end_lng DOUBLE PRECISION,
  total_distance_km NUMERIC(10,3) NOT NULL DEFAULT 0,
  surveys_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_shifts_agent_started
  ON public.agent_shifts (agent_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_shifts_project_status
  ON public.agent_shifts (project_id, status);

CREATE TABLE IF NOT EXISTS public.agent_location_points (
  id BIGSERIAL PRIMARY KEY,
  shift_id UUID NOT NULL REFERENCES public.agent_shifts(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.profiles(id),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy_m NUMERIC(6,2),
  speed_mps NUMERIC(6,2),
  battery_pct SMALLINT,
  is_charging BOOLEAN,
  network_type TEXT,
  app_version TEXT,
  pending_queue_count SMALLINT DEFAULT 0,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_loc_shift_time
  ON public.agent_location_points (shift_id, recorded_at ASC);
CREATE INDEX IF NOT EXISTS idx_agent_loc_agent_time
  ON public.agent_location_points (agent_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS public.survey_shift_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_id UUID NOT NULL REFERENCES public.surveys(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id),
  agent_id UUID NOT NULL REFERENCES public.profiles(id),
  old_lat DOUBLE PRECISION,
  old_lng DOUBLE PRECISION,
  new_lat DOUBLE PRECISION NOT NULL,
  new_lng DOUBLE PRECISION NOT NULL,
  reason TEXT NOT NULL,
  photo_drive_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
  admin_note TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shift_req_project_status
  ON public.survey_shift_requests (project_id, status);
CREATE INDEX IF NOT EXISTS idx_shift_req_agent
  ON public.survey_shift_requests (agent_id, created_at DESC);

-- Extend surveys table for shift linking and structured rejection feedback
ALTER TABLE public.surveys
  ADD COLUMN IF NOT EXISTS shift_id UUID REFERENCES public.agent_shifts(id),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS admin_note TEXT,
  ADD COLUMN IF NOT EXISTS required_action TEXT;

-- Enable Row Level Security
ALTER TABLE public.agent_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_location_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_shift_requests ENABLE ROW LEVEL SECURITY;

-- Policies: agents manage their own rows; admins/super_admins access all
DROP POLICY IF EXISTS agent_shifts_own_rw ON public.agent_shifts;
CREATE POLICY agent_shifts_own_rw ON public.agent_shifts
  FOR ALL USING (
    auth.uid() = agent_id
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.status = 'active' AND ur.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS agent_loc_own_rw ON public.agent_location_points;
CREATE POLICY agent_loc_own_rw ON public.agent_location_points
  FOR ALL USING (
    auth.uid() = agent_id
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.status = 'active' AND ur.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS shift_req_own_rw ON public.survey_shift_requests;
CREATE POLICY shift_req_own_rw ON public.survey_shift_requests
  FOR ALL USING (
    auth.uid() = agent_id
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.status = 'active' AND ur.role IN ('admin', 'super_admin')
    )
  );
