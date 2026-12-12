'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/dal';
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

  const { error: reviewError } = await supabase.from('survey_reviews').insert({
    survey_id: parsed.data.survey_id,
    reviewer_id: session.userId,
    decision: parsed.data.decision,
    reason: parsed.data.reason?.trim() || null,
    suggested_latitude: parsed.data.suggested_latitude ?? null,
    suggested_longitude: parsed.data.suggested_longitude ?? null,
  });

  if (reviewError) return { error: reviewError.message };

  const { error: updateError } = await supabase
    .from('surveys')
    .update({
      review_status: parsed.data.decision,
      suggested_latitude: parsed.data.suggested_latitude ?? null,
      suggested_longitude: parsed.data.suggested_longitude ?? null,
    })
    .eq('id', parsed.data.survey_id);

  if (updateError) return { error: updateError.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'REVIEW_SURVEY',
    entity_type: 'survey',
    entity_id: parsed.data.survey_id,
    metadata: {
      decision: parsed.data.decision,
      reason: parsed.data.reason?.trim() || null,
    },
  });

  revalidatePath('/admin/surveys');
  revalidatePath('/admin/locations');
  revalidatePath('/admin');
  return { success: true };
}
