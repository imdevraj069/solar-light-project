import { createClient } from '@/lib/supabase/server';
import { InstallationsClient } from '@/features/installations/installations-client';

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
      supabase.from('user_roles').select('user_id, profiles(full_name, email)').eq('role', 'installer').eq('status', 'active'),
    ]);

  const surveyOpts = (approvedSurveys ?? []).map((s) => ({
    id: s.id,
    label: `${s.pole_id} (${s.village_name ?? 'Site'})`,
  }));
  const installerOpts = (installerRoles ?? []).map((i) => {
    const prof = i.profiles as unknown as { full_name: string | null; email: string | null } | null;
    return { id: i.user_id, label: prof?.full_name || prof?.email || i.user_id };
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
