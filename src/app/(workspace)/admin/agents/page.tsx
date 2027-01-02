import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/auth/dal';
import { AgentsClient } from '@/features/agents/agents-client';
import type { Profile, Project, ProjectAgent } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function AgentsPage() {
  const session = await requireAdmin();
  const supabase = await createClient();

  const [{ data: agents }, { data: projects }, { data: assignments }] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('role', 'agent').order('created_at', { ascending: false }),
      supabase.from('projects').select('*').order('name', { ascending: true }),
      supabase.from('project_agents').select('*'),
    ]);

  return (
    <AgentsClient
      agents={(agents as Profile[]) ?? []}
      projects={(projects as Project[]) ?? []}
      assignments={(assignments as ProjectAgent[]) ?? []}
      isSuperAdmin={session.isSuperAdmin}
    />
  );
}
