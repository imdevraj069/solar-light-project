import { createClient } from '@/lib/supabase/server';
import {
  LocationsMapClient,
  type MapSurveyItem,
} from '@/features/locations/locations-map-client';
import type { Project, ProjectAgent } from '@/types/database';

export default async function LocationsMapPage() {
  const supabase = await createClient();

  const [{ data: surveys }, { data: projects }, { data: assignments }] =
    await Promise.all([
      supabase
        .from('surveys')
        .select('*, survey_media(drive_file_id, thumbnail_drive_file_id)')
        .order('captured_at', { ascending: false }),
      supabase.from('projects').select('id, name').order('name', { ascending: true }),
      supabase.from('project_agents').select('*').eq('status', 'active'),
    ]);

  return (
    <LocationsMapClient
      surveys={(surveys as MapSurveyItem[]) ?? []}
      projects={(projects as Pick<Project, 'id' | 'name'>[]) ?? []}
      assignments={(assignments as ProjectAgent[]) ?? []}
    />
  );
}
