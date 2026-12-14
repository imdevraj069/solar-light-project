import { createClient } from '@/lib/supabase/server';
import { PartnersClient } from '@/features/partners/partners-client';
import type { Organization, Project, ProjectParticipant } from '@/types/database';

export default async function PartnersPage() {
  const supabase = await createClient();

  const [{ data: organizations }, { data: projects }, { data: participants }] =
    await Promise.all([
      supabase.from('organizations').select('*').order('created_at', { ascending: false }),
      supabase.from('projects').select('*').order('name', { ascending: true }),
      supabase.from('project_participants').select('*'),
    ]);

  return (
    <PartnersClient
      organizations={(organizations as Organization[]) ?? []}
      projects={(projects as Project[]) ?? []}
      participants={(participants as ProjectParticipant[]) ?? []}
    />
  );
}
