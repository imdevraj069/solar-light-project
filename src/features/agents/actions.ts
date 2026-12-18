'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin, requireSuperAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const createAgentSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  email: z.string().email('Valid email is required'),
  phone: z.string().optional(),
  password: z.string().min(6, 'Temporary password must be at least 6 characters'),
  project_id: z.string().uuid('Select a project to assign'),
});

export async function createAgentAction(formData: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  project_id: string;
}) {
  const session = await requireAdmin();
  const parsed = createAgentSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid agent data' };
  }

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : 'Service role key not configured on server',
    };
  }

  const { data: authData, error: authError } =
    await adminClient.auth.admin.createUser({
      email: parsed.data.email.trim(),
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { name: parsed.data.name.trim() },
    });

  if (authError || !authData.user) {
    return { error: authError?.message ?? 'Failed to create auth user' };
  }

  const userId = authData.user.id;
  const supabase = await createClient();

  const { error: profileError } = await supabase.from('profiles').upsert({
    id: userId,
    full_name: parsed.data.name.trim(),
    email: parsed.data.email.trim(),
    phone: parsed.data.phone?.trim() || null,
    role: 'agent',
    is_active: true,
    status: 'active',
  });

  if (profileError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: profileError.message };
  }

  const { error: roleError } = await supabase.from('user_roles').upsert({
    user_id: userId,
    role: 'agent',
    status: 'active',
  });

  if (roleError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: roleError.message };
  }

  const { error: assignError } = await supabase.from('project_agents').upsert({
    project_id: parsed.data.project_id,
    agent_id: userId,
    status: 'active',
  });

  if (assignError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: assignError.message };
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_AGENT',
    entity_type: 'profile',
    entity_id: userId,
    metadata: {
      email: parsed.data.email.trim(),
      project_id: parsed.data.project_id,
    },
  });

  revalidatePath('/admin/agents');
  return { success: true };
}

export async function updateAgentAction(formData: {
  agentId: string;
  name: string;
  phone?: string;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase
    .from('profiles')
    .update({
      full_name: formData.name.trim(),
      phone: formData.phone?.trim() || null,
    })
    .eq('id', formData.agentId);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'UPDATE_AGENT',
    entity_type: 'profile',
    entity_id: formData.agentId,
    metadata: { name: formData.name.trim(), phone: formData.phone?.trim() || null },
  });

  revalidatePath('/admin/agents');
  return { success: true };
}

export async function toggleAgentStatusAction(
  agentId: string,
  nextStatus: 'active' | 'inactive'
) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase
    .from('profiles')
    .update({ status: nextStatus })
    .eq('id', agentId);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'TOGGLE_AGENT_STATUS',
    entity_type: 'profile',
    entity_id: agentId,
    metadata: { status: nextStatus },
  });

  revalidatePath('/admin/agents');
  return { success: true };
}

export async function assignAgentProjectAction(
  agentId: string,
  projectId: string,
  geofence?: {
    assigned_latitude?: number | null;
    assigned_longitude?: number | null;
    geofence_radius_km?: number | null;
  }
) {
  const session = await requireAdmin();
  const supabase = await createClient();

  // One agent can be assigned to only one project at a time
  const { error: deactError } = await supabase
    .from('project_agents')
    .update({ status: 'inactive' })
    .eq('agent_id', agentId)
    .eq('status', 'active');

  if (deactError) return { error: deactError.message };

  const { error } = await supabase.from('project_agents').upsert(
    {
      agent_id: agentId,
      project_id: projectId,
      status: 'active',
      assigned_latitude: geofence?.assigned_latitude ?? null,
      assigned_longitude: geofence?.assigned_longitude ?? null,
      geofence_radius_km: geofence?.geofence_radius_km ?? null,
    },
    { onConflict: 'project_id,agent_id' }
  );

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'ASSIGN_AGENT_PROJECT',
    entity_type: 'project_agents',
    entity_id: agentId,
    metadata: { project_id: projectId, ...geofence },
  });

  revalidatePath('/admin/agents');
  return { success: true };
}

export async function unassignAgentProjectAction(agentId: string) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase
    .from('project_agents')
    .update({ status: 'inactive' })
    .eq('agent_id', agentId)
    .eq('status', 'active');

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'UNASSIGN_AGENT_PROJECT',
    entity_type: 'project_agents',
    entity_id: agentId,
    metadata: {},
  });

  revalidatePath('/admin/agents');
  return { success: true };
}

export async function changeAgentPasswordAction(formData: {
  agentId: string;
  password: string;
}) {
  const session = await requireAdmin();
  if (!formData.password || formData.password.length < 6) {
    return { error: 'Password must be at least 6 characters' };
  }

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : 'Service role key not configured on server',
    };
  }

  const { error } = await adminClient.auth.admin.updateUserById(
    formData.agentId,
    { password: formData.password }
  );

  if (error) return { error: error.message };

  const supabase = await createClient();
  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CHANGE_AGENT_PASSWORD',
    entity_type: 'profile',
    entity_id: formData.agentId,
  });

  return { success: true };
}

export async function deleteUserAction(userId: string) {
  const session = await requireSuperAdmin();
  const adminClient = createAdminClient();

  const { error } = await adminClient.auth.admin.deleteUser(userId);
  if (error) return { error: error.message };

  const supabase = await createClient();
  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'DELETE_USER',
    entity_type: 'profile',
    entity_id: userId,
  });

  revalidatePath('/admin/agents');
  revalidatePath('/admin/drivers');
  return { success: true };
}
