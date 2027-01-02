import { createClient } from '@/lib/supabase/server';
import { ProjectsClient } from '@/features/projects/projects-client';
import type { Project, Village } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function ProjectsPage() {
  const supabase = await createClient();

  const [{ data: projects }, { data: villages }] = await Promise.all([
    supabase.from('projects').select('*').order('created_at', { ascending: false }),
    supabase.from('villages').select('*').order('name', { ascending: true }),
  ]);

  return (
    <ProjectsClient
      initialProjects={(projects as Project[]) ?? []}
      initialVillages={(villages as Village[]) ?? []}
    />
  );
}
