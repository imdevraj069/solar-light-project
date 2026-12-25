-- Atomic per-project / per-village pole_id serial counter
-- Prevents duplicate 001 / 002 / 003 serials when two field agents submit concurrently.

CREATE TABLE IF NOT EXISTS public.pole_serial_counters (
  scope_key TEXT PRIMARY KEY,
  last_serial INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Atomic increment RPC
CREATE OR REPLACE FUNCTION public.next_pole_serial(p_scope_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_next INTEGER;
BEGIN
  INSERT INTO public.pole_serial_counters (scope_key, last_serial, updated_at)
  VALUES (p_scope_key, 1, NOW())
  ON CONFLICT (scope_key) DO UPDATE
    SET last_serial = public.pole_serial_counters.last_serial + 1,
        updated_at = NOW()
  RETURNING last_serial INTO v_next;

  RETURN v_next;
END;
$$;

-- Non-destructive index to speed up duplicate checks & lookups
CREATE INDEX IF NOT EXISTS idx_surveys_scope_pole_id
  ON public.surveys (project_id, village_id, pole_id);

-- BEFORE INSERT trigger: auto-assign next atomic serial if pole_id is blank
-- OR collides with an existing survey in the same (project_id, village_id) scope.
CREATE OR REPLACE FUNCTION public.ensure_unique_pole_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_scope TEXT;
  v_serial INTEGER;
  v_exists BOOLEAN;
BEGIN
  v_scope := COALESCE(NEW.project_id::TEXT, 'global') || ':' || COALESCE(NEW.village_id::TEXT, 'all');

  IF NEW.pole_id IS NULL OR BTRIM(NEW.pole_id) = '' THEN
    v_serial := public.next_pole_serial(v_scope);
    NEW.pole_id := LPAD(v_serial::TEXT, 3, '0');
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.surveys
    WHERE COALESCE(project_id::TEXT, 'global') = COALESCE(NEW.project_id::TEXT, 'global')
      AND COALESCE(village_id::TEXT, 'all') = COALESCE(NEW.village_id::TEXT, 'all')
      AND pole_id = NEW.pole_id
  ) INTO v_exists;

  IF v_exists THEN
    v_serial := public.next_pole_serial(v_scope);
    NEW.pole_id := LPAD(v_serial::TEXT, 3, '0');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ensure_unique_pole_id ON public.surveys;
CREATE TRIGGER trg_ensure_unique_pole_id
  BEFORE INSERT ON public.surveys
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_unique_pole_id();
