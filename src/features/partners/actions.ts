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
  role?: 'trader' | 'vendor';
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { data: orgRow, error: orgErr } = await supabase
    .from('organizations')
    .select('type')
    .eq('id', formData.organization_id)
    .single();
  if (orgErr || !orgRow) return { error: 'Organization not found' };

  const verifiedRole = orgRow.type as 'trader' | 'vendor';

  const { error } = await supabase.from('project_participants').upsert(
    {
      project_id: formData.project_id,
      organization_id: formData.organization_id,
      role: verifiedRole,
    },
    { onConflict: 'project_id,organization_id' }
  );

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'ASSIGN_ORG_PROJECT',
    entity_type: 'project_participants',
    entity_id: formData.organization_id,
    metadata: { project_id: formData.project_id, role: verifiedRole },
  });

  revalidatePath('/admin/partners');
  return { success: true };
}

export async function removeOrgFromProjectAction(
  organizationId: string,
  projectId: string
) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { data: activePkgs } = await supabase
    .from('supply_packages')
    .select('id')
    .eq('project_id', projectId)
    .eq('status', 'active')
    .or(`trader_org_id.eq.${organizationId},vendor_org_id.eq.${organizationId}`);

  if (activePkgs && activePkgs.length > 0) {
    const pkgIds = activePkgs.map((p) => p.id);
    const { data: activeCons } = await supabase
      .from('consignments')
      .select('id')
      .in('supply_package_id', pkgIds)
      .limit(1);
    if (activeCons && activeCons.length > 0) {
      return {
        error:
          'Cannot remove organization: this project already has consignments under an active supply package.',
      };
    }
  }

  const { error } = await supabase
    .from('project_participants')
    .delete()
    .eq('organization_id', organizationId)
    .eq('project_id', projectId);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'REMOVE_ORG_PROJECT',
    entity_type: 'project_participants',
    entity_id: organizationId,
    metadata: { project_id: projectId },
  });

  revalidatePath('/admin/partners');
  return { success: true };
}

export async function syncOrgProjectsAction(
  organizationId: string,
  projectIds: string[]
) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { data: orgRow, error: orgErr } = await supabase
    .from('organizations')
    .select('type')
    .eq('id', organizationId)
    .single();
  if (orgErr || !orgRow) return { error: 'Organization not found' };

  const verifiedRole = orgRow.type as 'trader' | 'vendor';

  const { data: currentRows, error: curErr } = await supabase
    .from('project_participants')
    .select('project_id')
    .eq('organization_id', organizationId);
  if (curErr) return { error: curErr.message };

  const currentIds = new Set((currentRows ?? []).map((r) => r.project_id as string));
  const targetIds = new Set(projectIds);

  const toAdd = projectIds.filter((id) => !currentIds.has(id));
  const toRemove = Array.from(currentIds).filter((id) => !targetIds.has(id));

  for (const pid of toRemove) {
    const res = await removeOrgFromProjectAction(organizationId, pid);
    if (res.error) return res;
  }

  if (toAdd.length > 0) {
    const { error: addErr } = await supabase.from('project_participants').upsert(
      toAdd.map((pid) => ({
        project_id: pid,
        organization_id: organizationId,
        role: verifiedRole,
      })),
      { onConflict: 'project_id,organization_id' }
    );
    if (addErr) return { error: addErr.message };
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'SYNC_ORG_PROJECTS',
    entity_type: 'project_participants',
    entity_id: organizationId,
    metadata: { project_ids: projectIds, role: verifiedRole },
  });

  revalidatePath('/admin/partners');
  return { success: true };
}

export async function linkSupplyPackageAction(formData: {
  project_id: string;
  trader_org_id: string;
  vendor_org_id: string;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  if (formData.trader_org_id === formData.vendor_org_id) {
    return { error: 'Trader and Vendor must be different organizations' };
  }

  // Ensure both organizations are assigned as project participants
  await supabase.from('project_participants').upsert(
    [
      { project_id: formData.project_id, organization_id: formData.trader_org_id, role: 'trader' },
      { project_id: formData.project_id, organization_id: formData.vendor_org_id, role: 'vendor' },
    ],
    { onConflict: 'project_id,organization_id' }
  );

  const { data: existing } = await supabase
    .from('supply_packages')
    .select('id')
    .eq('project_id', formData.project_id)
    .eq('trader_org_id', formData.trader_org_id)
    .eq('vendor_org_id', formData.vendor_org_id)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from('supply_packages')
      .update({ status: 'active' })
      .eq('id', existing.id);
    if (error) return { error: error.message };
  } else {
    const { error } = await supabase.from('supply_packages').insert({
      project_id: formData.project_id,
      trader_org_id: formData.trader_org_id,
      vendor_org_id: formData.vendor_org_id,
      status: 'active',
    });
    if (error) return { error: error.message };
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'LINK_SUPPLY_PACKAGE',
    entity_type: 'supply_packages',
    entity_id: formData.project_id,
    metadata: formData,
  });

  revalidatePath('/admin/partners');
  return { success: true };
}
