'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const orgSchema = z.object({
  name: z.string().min(2, 'Organization name is required'),
  type: z.enum(['trader', 'vendor']),
  gst_number: z.string().optional(),
});

const memberSchema = z.object({
  organization_id: z.string().uuid(),
  full_name: z.string().min(2, 'Name is required'),
  email: z.string().email('Valid email is required'),
  phone: z.string().optional(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  org_role: z.enum(['owner', 'manager', 'staff']),
  org_type: z.enum(['trader', 'vendor']),
});

export async function createOrganizationAction(formData: {
  name: string;
  type: 'trader' | 'vendor';
  gst_number?: string;
}) {
  const session = await requireAdmin();
  const parsed = orgSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid organization data' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('organizations')
    .insert({
      name: parsed.data.name.trim(),
      type: parsed.data.type,
      gst_number: parsed.data.gst_number?.trim() || null,
      status: 'active',
    })
    .select()
    .single();

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_ORGANIZATION',
    entity_type: 'organization',
    entity_id: data.id,
    metadata: { name: data.name, type: data.type },
  });

  revalidatePath('/admin/partners');
  return { data };
}

export async function addOrgMemberAction(formData: {
  organization_id: string;
  full_name: string;
  email: string;
  phone?: string;
  password: string;
  org_role: 'owner' | 'manager' | 'staff';
  org_type: 'trader' | 'vendor';
}) {
  const session = await requireAdmin();
  const parsed = memberSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid member data' };
  }

  const supabase = await createClient();

  // Always derive org_type from the database, never trust client input
  const { data: orgRow, error: orgLookupError } = await supabase
    .from('organizations')
    .select('type')
    .eq('id', parsed.data.organization_id)
    .single();

  if (orgLookupError || !orgRow) {
    return { error: 'Organization not found' };
  }
  const verifiedOrgType = orgRow.type as 'trader' | 'vendor';

  const adminClient = createAdminClient();
  const { data: authData, error: authError } =
    await adminClient.auth.admin.createUser({
      email: parsed.data.email.trim(),
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { name: parsed.data.full_name.trim() },
    });

  if (authError || !authData.user) {
    return { error: authError?.message ?? 'Failed to create user' };
  }

  const userId = authData.user.id;

  const { error: profileError } = await supabase.from('profiles').upsert({
    id: userId,
    full_name: parsed.data.full_name.trim(),
    email: parsed.data.email.trim(),
    phone: parsed.data.phone?.trim() || null,
    role: verifiedOrgType,
    is_active: true,
    status: 'active',
  });

  if (profileError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: profileError.message };
  }

  const { error: roleError } = await supabase.from('user_roles').upsert({
    user_id: userId,
    role: verifiedOrgType,
    status: 'active',
  });

  if (roleError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: roleError.message };
  }

  const { error: memberError } = await supabase
    .from('organization_members')
    .upsert({
      organization_id: parsed.data.organization_id,
      user_id: userId,
      org_role: parsed.data.org_role,
      status: 'active',
    });

  if (memberError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: memberError.message };
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'ADD_ORG_MEMBER',
    entity_type: 'organization_members',
    entity_id: userId,
    metadata: {
      organization_id: parsed.data.organization_id,
      org_role: parsed.data.org_role,
    },
  });

  revalidatePath('/admin/partners');
  return { success: true };
}

export async function assignOrgToProjectAction(formData: {
  project_id: string;
  organization_id: string;
  role: 'trader' | 'vendor';
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase.from('project_participants').upsert(
    {
      project_id: formData.project_id,
      organization_id: formData.organization_id,
      role: formData.role,
    },
    { onConflict: 'project_id,organization_id' }
  );

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'ASSIGN_ORG_PROJECT',
    entity_type: 'project_participants',
    entity_id: formData.organization_id,
    metadata: { project_id: formData.project_id, role: formData.role },
  });

  revalidatePath('/admin/partners');
  return { success: true };
}
