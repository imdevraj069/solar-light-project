'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

const createClusterSchema = z.object({
  project_id: z.string().uuid('Select a project'),
  name: z.string().min(2, 'Cluster name is required'),
  code: z.string().optional(),
  survey_ids: z.array(z.string().uuid()).min(1, 'Select at least one location'),
});

export async function createClusterAction(formData: {
  project_id: string;
  name: string;
  code?: string;
  survey_ids: string[];
}) {
  const session = await requireAdmin();
  const parsed = createClusterSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid cluster data' };
  }

  const supabase = await createClient();
  const { data: cluster, error: clusterError } = await supabase
    .from('clusters')
    .insert({
      project_id: parsed.data.project_id,
      name: parsed.data.name.trim(),
      code: parsed.data.code?.trim().toUpperCase() || null,
      status: 'draft',
      created_by: session.userId,
    })
    .select()
    .single();

  if (clusterError || !cluster) {
    return { error: clusterError?.message ?? 'Failed to create cluster' };
  }

  const rows = parsed.data.survey_ids.map((surveyId) => ({
    cluster_id: cluster.id,
    survey_id: surveyId,
  }));

  const { error: locError } = await supabase
    .from('cluster_locations')
    .insert(rows);

  if (locError) {
    return { error: locError.message };
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_CLUSTER',
    entity_type: 'cluster',
    entity_id: cluster.id,
    metadata: {
      name: cluster.name,
      location_count: parsed.data.survey_ids.length,
    },
  });

  revalidatePath('/admin/clusters');
  return { data: cluster };
}

export async function finalizeClusterAction(clusterId: string) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase
    .from('clusters')
    .update({ status: 'finalized' })
    .eq('id', clusterId);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'FINALIZE_CLUSTER',
    entity_type: 'cluster',
    entity_id: clusterId,
    metadata: { status: 'finalized' },
  });

  revalidatePath('/admin/clusters');
  return { success: true };
}
