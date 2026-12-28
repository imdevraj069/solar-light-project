'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

const checklistItemSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(2),
  required: z.boolean().optional(),
});

const projectSchema = z.object({
  name: z.string().min(2, 'Project name is required'),
  code: z.string().min(2, 'Project code is required'),
  district: z.string().optional(),
  state: z.string().optional(),
  warehouse_name: z.string().optional(),
  warehouse_latitude: z.number().finite().nullable().optional(),
  warehouse_longitude: z.number().finite().nullable().optional(),
  dispatch_checklist_config: z.array(checklistItemSchema).optional(),
});

const villageSchema = z.object({
  project_id: z.string().uuid('Select a valid project'),
  name: z.string().min(2, 'Village name is required'),
  code: z.string().optional(),
});

export async function createProjectAction(formData: {
  name: string;
  code: string;
  district?: string;
  state?: string;
  warehouse_name?: string;
  warehouse_latitude?: number | null;
  warehouse_longitude?: number | null;
}) {
  const session = await requireAdmin();
  const parsed = projectSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid project data' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('projects')
    .insert({
      name: parsed.data.name.trim(),
      code: parsed.data.code.trim().toUpperCase(),
      district: parsed.data.district?.trim() || null,
      state: parsed.data.state?.trim() || null,
      warehouse_name: parsed.data.warehouse_name?.trim() || null,
      warehouse_latitude: parsed.data.warehouse_latitude ?? null,
      warehouse_longitude: parsed.data.warehouse_longitude ?? null,
      status: 'active',
    })
    .select()
    .single();

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_PROJECT',
    entity_type: 'project',
    entity_id: data.id,
    metadata: { name: data.name, code: data.code },
  });

  revalidatePath('/admin/projects');
  return { data };
}

export async function updateProjectAction(formData: {
  id: string;
  name: string;
  code: string;
  warehouse_name?: string;
  warehouse_latitude?: number | null;
  warehouse_longitude?: number | null;
  dispatch_checklist_config?: Array<{ key: string; label: string; required?: boolean }>;
}) {
  const session = await requireAdmin();
  const parsed = projectSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid project data' };
  }

  const updatePayload: Record<string, unknown> = {
    name: parsed.data.name.trim(),
    code: parsed.data.code.trim().toUpperCase(),
    warehouse_name: parsed.data.warehouse_name?.trim() || null,
    warehouse_latitude: parsed.data.warehouse_latitude ?? null,
    warehouse_longitude: parsed.data.warehouse_longitude ?? null,
  };
  if (parsed.data.dispatch_checklist_config !== undefined) {
    updatePayload.dispatch_checklist_config = parsed.data.dispatch_checklist_config;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('projects')
    .update(updatePayload)
    .eq('id', formData.id)
    .select()
    .single();

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'UPDATE_PROJECT',
    entity_type: 'project',
    entity_id: data.id,
    metadata: { name: data.name, code: data.code },
  });

  revalidatePath('/admin/projects');
  revalidatePath('/admin/consignments');
  return { data };
}

export async function createVillageAction(formData: {
  project_id: string;
  name: string;
  code?: string;
}) {
  const session = await requireAdmin();
  const parsed = villageSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid village data' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('villages')
    .insert({
      project_id: parsed.data.project_id,
      name: parsed.data.name.trim(),
      code: parsed.data.code?.trim() || null,
    })
    .select()
    .single();

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_VILLAGE',
    entity_type: 'village',
    entity_id: data.id,
    metadata: { name: data.name, project_id: data.project_id },
  });

  revalidatePath('/admin/projects');
  return { data };
}
