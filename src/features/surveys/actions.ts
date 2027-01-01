'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin, requireSuperAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import type { ReviewStatus } from '@/types/database';

const reviewSchema = z.object({
  survey_id: z.string().uuid(),
  decision: z.enum([
    'under_review',
    'approved',
    'rejected',
    'shifting_requested',
  ]),
  reason: z.string().optional(),
  suggested_latitude: z.number().optional(),
  suggested_longitude: z.number().optional(),
});

export async function submitSurveyReviewAction(formData: {
  survey_id: string;
  decision: ReviewStatus;
  reason?: string;
  suggested_latitude?: number;
  suggested_longitude?: number;
}) {
  const session = await requireAdmin();
  const parsed = reviewSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid review data' };
  }

  const supabase = await createClient();

  const { error } = await supabase.rpc('submit_survey_review', {
    p_survey_id: parsed.data.survey_id,
    p_reviewer_id: session.userId,
    p_decision: parsed.data.decision,
    p_reason: parsed.data.reason?.trim() || null,
    p_suggested_lat: parsed.data.suggested_latitude ?? null,
    p_suggested_lng: parsed.data.suggested_longitude ?? null,
  });

  if (error) return { error: error.message };

  revalidatePath('/admin/surveys');
  revalidatePath('/admin/locations');
  revalidatePath('/admin');
  return { success: true };
}

export async function deleteSurveyAction(surveyId: string) {
  const session = await requireAdmin();
  const supabase = await createClient();

  await supabase.from('cluster_locations').delete().eq('survey_id', surveyId);
  await supabase.from('survey_reviews').delete().eq('survey_id', surveyId);
  await supabase.from('survey_media').delete().eq('survey_id', surveyId);

  const { error } = await supabase.from('surveys').delete().eq('id', surveyId);
  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'DELETE_SURVEY',
    entity_type: 'survey',
    entity_id: surveyId,
  });

  revalidatePath('/admin/surveys');
  revalidatePath('/admin/locations');
  revalidatePath('/admin/clusters');
  revalidatePath('/admin');
  return { success: true };
}

const updateSurveySchema = z.object({
  survey_id: z.string().uuid(),
  pole_id: z.string().min(1),
  site_name: z.string().optional(),
  latitude: z.number().finite(),
  longitude: z.number().finite(),
  recommended_wattage: z.string().optional(),
  shading_status: z.string().optional(),
  remarks: z.string().optional(),
});

export async function updateSurveyDetailsAction(formData: {
  survey_id: string;
  pole_id: string;
  site_name?: string;
  latitude: number;
  longitude: number;
  recommended_wattage?: string;
  shading_status?: string;
  remarks?: string;
}) {
  const session = await requireAdmin();
  const parsed = updateSurveySchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid survey data' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('surveys')
    .update({
      pole_id: parsed.data.pole_id.trim(),
      site_name: parsed.data.site_name?.trim() || null,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      recommended_wattage: parsed.data.recommended_wattage?.trim() || null,
      shading_status: parsed.data.shading_status?.trim() || null,
      remarks: parsed.data.remarks?.trim() || null,
    })
    .eq('id', parsed.data.survey_id);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'UPDATE_SURVEY_DETAILS',
    entity_type: 'survey',
    entity_id: parsed.data.survey_id,
  });

  revalidatePath('/admin/surveys');
  revalidatePath('/admin/locations');
  revalidatePath('/admin');
  return { success: true };
}

const createSurveyByAdminSchema = z.object({
  project_id: z.string().uuid('Select a valid project'),
  village_id: z.string().uuid().optional().nullable(),
  pole_id: z.string().min(1, 'Pole ID is required'),
  site_name: z.string().optional(),
  latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90'),
  longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180'),
  recommended_wattage: z.string().optional(),
  shading_status: z.string().optional(),
  remarks: z.string().optional(),
  captured_at: z.string().optional(),
  auto_approve: z.boolean().optional(),
});

export async function createSurveyByAdminAction(formData: {
  project_id: string;
  village_id?: string | null;
  pole_id: string;
  site_name?: string;
  latitude: number;
  longitude: number;
  recommended_wattage?: string;
  shading_status?: string;
  remarks?: string;
  captured_at?: string;
  auto_approve?: boolean;
}) {
  const session = await requireAdmin();
  const parsed = createSurveyByAdminSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid survey data' };
  }

  const supabase = await createClient();
  const capturedIso =
    parsed.data.captured_at && !Number.isNaN(Date.parse(parsed.data.captured_at))
      ? new Date(parsed.data.captured_at).toISOString()
      : new Date().toISOString();

  const { data: created, error } = await supabase
    .from('surveys')
    .insert({
      project_id: parsed.data.project_id,
      village_id: parsed.data.village_id || null,
      agent_id: session.userId,
      pole_id: parsed.data.pole_id.trim(),
      site_name: parsed.data.site_name?.trim() || null,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      recommended_wattage: parsed.data.recommended_wattage?.trim() || 'Others',
      shading_status: parsed.data.shading_status?.trim() || null,
      remarks: parsed.data.remarks?.trim() || null,
      captured_at: capturedIso,
      review_status: parsed.data.auto_approve ? 'approved' : 'under_review',
    })
    .select('id')
    .single();

  if (error || !created) {
    return { error: error?.message ?? 'Failed to create survey' };
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_SURVEY_ADMIN',
    entity_type: 'survey',
    entity_id: created.id,
  });

  revalidatePath('/admin/surveys');
  revalidatePath('/admin/locations');
  revalidatePath('/admin');
  return { success: true, surveyId: created.id as string };
}
