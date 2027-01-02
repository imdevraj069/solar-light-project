import { createClient } from '@/lib/supabase/server';
import { ClustersClient } from '@/features/clusters/clusters-client';
import type {
  Project,
  Village,
  Survey,
  Cluster,
  ClusterLocation,
  ProjectAgent,
} from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function ClustersPage() {
  const supabase = await createClient();

  const [
    { data: projects },
    { data: villages },
    { data: approvedSurveys },
    { data: clusters },
    { data: clusterLocations },
    { data: assignments },
  ] = await Promise.all([
    supabase.from('projects').select('*').order('name', { ascending: true }),
    supabase.from('villages').select('*').order('name', { ascending: true }),
    supabase
      .from('surveys')
      .select('*')
      .eq('review_status', 'approved')
      .order('captured_at', { ascending: false }),
    supabase.from('clusters').select('*').order('created_at', { ascending: false }),
    supabase.from('cluster_locations').select('*'),
    supabase.from('project_agents').select('*').eq('status', 'active'),
  ]);

  return (
    <ClustersClient
      projects={(projects as Project[]) ?? []}
      villages={(villages as Village[]) ?? []}
      approvedSurveys={(approvedSurveys as Survey[]) ?? []}
      clusters={(clusters as Cluster[]) ?? []}
      clusterLocations={(clusterLocations as ClusterLocation[]) ?? []}
      assignments={(assignments as ProjectAgent[]) ?? []}
    />
  );
}
