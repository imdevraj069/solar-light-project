import { createClient } from '@/lib/supabase/server';
import { Wrench } from 'lucide-react';

export default async function InstallationsPage() {
  const supabase = await createClient();
  const [{ data: tasks }, { data: qc }] = await Promise.all([
    supabase.from('installation_tasks').select('*').order('created_at', { ascending: false }),
    supabase.from('qc_inspections').select('*').order('created_at', { ascending: false }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Installations & QC
        </h1>
        <p className="text-sm text-slate-500">
          13-stage site installation progress and quality inspection records.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 mb-3">
            <Wrench className="h-5 w-5 text-amber-600" />
            <h2>Installation Tasks ({tasks?.length ?? 0})</h2>
          </div>
          {!tasks || tasks.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No installation tasks assigned yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {tasks.map((t) => (
                <div key={t.id} className="py-2.5 flex justify-between">
                  <span className="font-medium text-slate-900">{t.stage_name}</span>
                  <span className="capitalize text-slate-600">{t.status.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-3">
            QC Inspections ({qc?.length ?? 0})
          </h2>
          {!qc || qc.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No QC inspections recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {qc.map((q) => (
                <div key={q.id} className="py-2.5 flex justify-between">
                  <span className="font-mono text-slate-700">{q.survey_id.slice(0, 8)}</span>
                  <span className="capitalize text-slate-600">{q.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
