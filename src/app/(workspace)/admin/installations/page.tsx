import { createClient } from '@/lib/supabase/server';
import { InstallationsClient } from '@/features/installations/installations-client';

export const dynamic = 'force-dynamic';

export default async function InstallationsPage() {
  const supabase = await createClient();
  const [{ data: tasks }, { data: qc }, { data: approvedSurveys }, { data: installerRoles }] =
    await Promise.all([
      supabase
        .from('installation_tasks')
        .select('*, surveys(pole_id, village_name), installation_evidence(id, drive_file_id, remarks)')
        .order('created_at', { ascending: false }),
      supabase.from('qc_inspections').select('*').order('created_at', { ascending: false }),
      supabase.from('surveys').select('id, pole_id, village_name').eq('review_status', 'approved').order('pole_id'),
      supabase.from('user_roles').select('user_id').eq('role', 'installer').eq('status', 'active'),
    ]);

  const installerIds = Array.from(
    new Set((installerRoles ?? []).map((i) => i.user_id).filter(Boolean))
  );
  const profileMap = new Map<string, { full_name: string | null; email: string | null }>();
  if (installerIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', installerIds);
    for (const p of profiles ?? []) {
      profileMap.set(p.id, { full_name: p.full_name, email: p.email });
    }
  }

  const surveyOpts = (approvedSurveys ?? []).map((s) => ({
    id: s.id,
    label: `${s.pole_id} (${s.village_name ?? 'Site'})`,
  }));
  const installerOpts = installerIds.map((id) => {
    const prof = profileMap.get(id);
    return { id, label: prof?.full_name || prof?.email || id };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Installations &amp; QC
        </h1>
        <p className="text-sm text-slate-500">
          Site installation task assignment, Drive evidence review, and quality inspection records.
        </p>
      </div>
      <InstallationsClient
        tasks={(tasks ?? []) as unknown as Parameters<typeof InstallationsClient>[0]['tasks']}
        qc={(qc ?? []) as unknown as Parameters<typeof InstallationsClient>[0]['qc']}
        approvedSurveys={surveyOpts}
        installers={installerOpts}
      />
    </div>
  );
}
