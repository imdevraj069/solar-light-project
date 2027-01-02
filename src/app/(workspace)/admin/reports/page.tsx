import { createClient } from '@/lib/supabase/server';
import { FileBarChart } from 'lucide-react';
import { ClientExportPanel } from '@/features/reports/client-export-panel';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const supabase = await createClient();
  const [{ data: projects }, { data: surveys }, { data: consignments }, { data: qc }] =
    await Promise.all([
      supabase.from('projects').select('id, name, code').order('name', { ascending: true }),
      supabase.from('surveys').select('id, project_id, review_status'),
      supabase.from('consignments').select('id, status'),
      supabase.from('qc_inspections').select('id, status'),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Operational Reports &amp; MIS
        </h1>
        <p className="text-sm text-slate-500">
          Project-wise survey, consignment, QC readiness summary, and client report exports.
        </p>
      </div>

      <ClientExportPanel projects={projects ?? []} />

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <FileBarChart className="h-5 w-5 text-amber-600" />
          <h2>Project Execution Summary</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Total Sites</th>
                <th className="px-4 py-3">Approved Sites</th>
                <th className="px-4 py-3">Shifting Requested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(projects ?? []).map((p) => {
                const pSurveys = (surveys ?? []).filter((s) => s.project_id === p.id);
                const approved = pSurveys.filter((s) => s.review_status === 'approved').length;
                const shifting = pSurveys.filter((s) => s.review_status === 'shifting_requested').length;
                return (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {p.name} <span className="font-mono text-xs text-slate-500">({p.code})</span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{pSurveys.length}</td>
                    <td className="px-4 py-3 tabular-nums text-emerald-700 font-medium">{approved}</td>
                    <td className="px-4 py-3 tabular-nums text-purple-700">{shifting}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div>Total Consignments: <strong>{consignments?.length ?? 0}</strong></div>
          <div>Total QC Inspections: <strong>{qc?.length ?? 0}</strong></div>
        </div>
      </div>
    </div>
  );
}
