import { createClient } from '@/lib/supabase/server';
import { PartnersClient } from '@/features/partners/partners-client';
import type { Organization, Project, ProjectParticipant } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function PartnersPage() {
  const supabase = await createClient();

  const [
    { data: organizations },
    { data: projects },
    { data: participants },
    { data: members },
    { data: supplyPackages },
  ] = await Promise.all([
    supabase.from('organizations').select('*').order('created_at', { ascending: false }),
    supabase.from('projects').select('*').order('name', { ascending: true }),
    supabase.from('project_participants').select('*'),
    supabase
      .from('organization_members')
      .select('id, organization_id, user_id, org_role, status, profiles(full_name, email)')
      .order('created_at', { ascending: true }),
    supabase
      .from('supply_packages')
      .select('id, project_id, trader_org_id, vendor_org_id, status')
      .eq('status', 'active'),
  ]);

  return (
    <PartnersClient
      organizations={(organizations as Organization[]) ?? []}
      projects={(projects as Project[]) ?? []}
      participants={(participants as ProjectParticipant[]) ?? []}
      members={(members ?? []).map((m) => ({
        id: m.id as string,
        organization_id: m.organization_id as string,
        user_id: m.user_id as string,
        org_role: m.org_role as string,
        status: m.status as string,
        profiles: (Array.isArray(m.profiles) ? m.profiles[0] ?? null : m.profiles) as {
          full_name: string | null;
          email: string | null;
        } | null,
      }))}
      supplyPackages={(supplyPackages ?? []) as Array<{
        id: string;
        project_id: string;
        trader_org_id: string;
        vendor_org_id: string;
        status: string;
      }>}
    />
  );
}
