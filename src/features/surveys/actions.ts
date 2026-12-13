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
  const session = await requireSuperAdmin();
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
