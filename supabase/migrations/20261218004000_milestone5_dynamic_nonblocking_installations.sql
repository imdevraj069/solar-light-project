-- ============================================================================
-- Milestone 5: Vendor-Configured Dynamic Non-Blocking Installation Stages
-- ============================================================================

-- 1. Add require_gps flag to installation_task_definitions
ALTER TABLE public.installation_task_definitions
  ADD COLUMN IF NOT EXISTS require_gps BOOLEAN NOT NULL DEFAULT true;

-- 2. Ensure installation_tasks.status allows 'completed' for non-blocking progression
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.installation_tasks'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%status%';
  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.installation_tasks DROP CONSTRAINT %I', v_constraint);
  END IF;
END $$;

ALTER TABLE public.installation_tasks
  ADD CONSTRAINT installation_tasks_status_check
  CHECK (status IN ('not_started', 'in_progress', 'submitted_for_review', 'completed', 'approved', 'rework_required'));

-- 3. Non-Blocking Installer Completion RPC (requires uploaded Drive evidence)
CREATE OR REPLACE FUNCTION public.complete_installation_task(
  p_task_id UUID,
  p_form_responses JSONB DEFAULT '{}'::jsonb,
  p_checklist_responses JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_task RECORD;
  v_ev_count INTEGER;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT it.*, s.project_id
  INTO v_task
  FROM public.installation_tasks it
  JOIN public.surveys s ON s.id = it.survey_id
  WHERE it.id = p_task_id
  FOR UPDATE OF it;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Installation task not found';
  END IF;

  IF NOT (
    public.is_admin(v_actor)
    OR v_task.assigned_to = v_actor
    OR EXISTS (
      SELECT 1 FROM public.project_participants pp
      JOIN public.organization_members om ON om.organization_id = pp.organization_id
      WHERE pp.project_id = v_task.project_id
        AND om.user_id = v_actor
        AND om.status = 'active'
    )
  ) THEN
    RAISE EXCEPTION 'Forbidden: not authorized to complete this installation task';
  END IF;

  SELECT COUNT(*) INTO v_ev_count
  FROM public.installation_evidence
  WHERE task_id = p_task_id
    AND drive_file_id IS NOT NULL
    AND length(trim(drive_file_id)) > 0;

  IF v_ev_count = 0 THEN
    RAISE EXCEPTION 'Cannot complete installation task: finalized Google Drive evidence is required';
  END IF;

  UPDATE public.installation_tasks
  SET status = 'completed',
      form_responses = COALESCE(p_form_responses, form_responses),
      checklist_responses = COALESCE(p_checklist_responses, checklist_responses),
      completed_at = now(),
      completed_by = v_actor,
      updated_at = now()
  WHERE id = p_task_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor,
    'COMPLETE_INSTALLATION_TASK',
    'installation_tasks',
    p_task_id::TEXT,
    jsonb_build_object(
      'previous_status', v_task.status,
      'new_status', 'completed',
      'evidence_count', v_ev_count
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'task_id', p_task_id,
    'status', 'completed',
    'evidence_count', v_ev_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_installation_task(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_installation_task(UUID, JSONB, JSONB) TO authenticated, service_role;
