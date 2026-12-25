import { createClient } from '@/lib/supabase/server';
import {
  LocationsMapClient,
  type MapSurveyItem,
} from '@/features/locations/locations-map-client';
import type { Project, ProjectAgent } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function LocationsMapPage() {
  const supabase = await createClient();

  const [{ data: surveys }, { data: projects }, { data: assignments }, { data: clusters }, { data: clusterLocations }] =
    await Promise.all([
      supabase
        .from('surveys')
        .select('*, survey_media(drive_file_id)')
        .order('captured_at', { ascending: false }),
      supabase.from('projects').select('id, name').order('name', { ascending: true }),
      supabase.from('project_agents').select('*').eq('status', 'active'),
      supabase.from('clusters').select('id, name, heatmap_color, drop_location_name, drop_latitude, drop_longitude'),
      supabase.from('cluster_locations').select('cluster_id, survey_id'),
    ]);

  return (
    <LocationsMapClient
      surveys={(surveys as MapSurveyItem[]) ?? []}
      projects={(projects as Pick<Project, 'id' | 'name'>[]) ?? []}
      assignments={(assignments as ProjectAgent[]) ?? []}
      clusters={(clusters as Array<{ id: string; name: string; drop_location_name?: string | null; drop_latitude?: number | null; drop_longitude?: number | null }>) ?? []}
      clusterLocations={(clusterLocations as Array<{ cluster_id: string; survey_id: string }>) ?? []}
    />
  );
}
