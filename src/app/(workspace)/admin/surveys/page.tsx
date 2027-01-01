import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/auth/dal';
import {
  SurveysClient,
  type SurveyWithRelations,
} from '@/features/surveys/surveys-client';
import { ShiftRequestsPanel } from '@/features/surveys/shift-requests-panel';
import type { Project, Village, Profile, ProjectAgent } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function SurveysPage() {
  const session = await requireAdmin();
  const supabase = await createClient();

  const [
    { data: surveys },
    { data: projects },
    { data: villages },
    { data: agents },
    { data: assignments },
  ] = await Promise.all([
    supabase
      .from('surveys')
      .select('*, survey_media(drive_file_id)')
      .order('captured_at', { ascending: false }),
    supabase.from('projects').select('*').order('name', { ascending: true }),
    supabase.from('villages').select('*').order('name', { ascending: true }),
    supabase.from('profiles').select('*'),
    supabase.from('project_agents').select('*').eq('status', 'active'),
  ]);

  return (
    <>
      <SurveysClient
        surveys={(surveys as SurveyWithRelations[]) ?? []}
        projects={(projects as Project[]) ?? []}
        villages={(villages as Village[]) ?? []}
        agents={(agents as Profile[]) ?? []}
        assignments={(assignments as ProjectAgent[]) ?? []}
        isSuperAdmin={session.isSuperAdmin}
      />
      <ShiftRequestsPanel />
    </>
  );
}
