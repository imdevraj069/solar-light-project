'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export async function createInstallationTaskAction(formData: {
  survey_id: string;
  stage_name: string;
  stage_code?: string;
  pole_sequence?: number;
  assigned_to?: string;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase.from('installation_tasks').insert({
    survey_id: formData.survey_id,
    stage_name: formData.stage_name,
    stage_code: formData.stage_code ?? null,
    pole_sequence: formData.pole_sequence ?? 1,
    assigned_to: formData.assigned_to ?? null,
    status: 'not_started',
  });

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_INSTALLATION_TASK',
    entity_type: 'installation_tasks',
    entity_id: formData.survey_id,
    metadata: {
      stage_name: formData.stage_name,
      assigned_to: formData.assigned_to ?? null,
      pole_sequence: formData.pole_sequence ?? 1,
    },
  });

  revalidatePath('/admin/installations');
  return { success: true };
}

export async function reviewInstallationTaskAction(formData: {
  task_id: string;
  decision: 'approved' | 'rework_required';
  notes?: string;
}) {
  await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase.rpc('review_installation_task', {
    p_task_id: formData.task_id,
    p_decision: formData.decision,
    p_notes: formData.notes?.trim() || null,
  });

  if (error) return { error: error.message };

  revalidatePath('/admin/installations');
  return { success: true };
}

export async function submitQcInspectionAction(formData: {
  survey_id: string;
  status: 'approved' | 'rework_required';
  notes?: string;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase.from('qc_inspections').insert({
    survey_id: formData.survey_id,
    inspector_id: session.userId,
    status: formData.status,
    notes: formData.notes?.trim() || null,
  });

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'SUBMIT_QC_INSPECTION',
    entity_type: 'qc_inspections',
    entity_id: formData.survey_id,
    metadata: { status: formData.status },
  });

  revalidatePath('/admin/installations');
  return { success: true };
}
