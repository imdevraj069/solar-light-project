import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function QcPage() {
  await requireAdmin();
  const supabase = await createClient();

  const { data: surveys } = await supabase
    .from('surveys')
    .select('id, pole_id, site_name, review_status, recommended_wattage, shading_status, captured_at')
    .order('captured_at', { ascending: false })
    .limit(200);

  const list = surveys ?? [];
  const approved = list.filter((s) => s.review_status === 'approved').length;
  const shifting = list.filter((s) => s.review_status === 'shifting_requested').length;
  const rejected = list.filter((s) => s.review_status === 'rejected').length;
  const pending = list.filter(
    (s) => s.review_status === 'submitted' || s.review_status === 'under_review'
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Quality Control (QC)</h1>
        <p className="text-sm text-slate-500">
          Survey and site-readiness quality summary across the latest 200 records.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-xs font-semibold uppercase text-emerald-700">Approved</p>
          <p className="mt-1 text-2xl font-black text-emerald-950">{approved}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-xs font-semibold uppercase text-amber-700">Pending QC</p>
          <p className="mt-1 text-2xl font-black text-amber-950">{pending}</p>
        </div>
        <div className="rounded-2xl border border-purple-200 bg-purple-50 p-4">
          <p className="text-xs font-semibold uppercase text-purple-700">Shifting Req.</p>
          <p className="mt-1 text-2xl font-black text-purple-950">{shifting}</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
          <p className="text-xs font-semibold uppercase text-rose-700">Rejected</p>
          <p className="mt-1 text-2xl font-black text-rose-950">{rejected}</p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Pole ID</th>
              <th className="px-4 py-3">Site</th>
              <th className="px-4 py-3">Wattage</th>
              <th className="px-4 py-3">Shading</th>
              <th className="px-4 py-3">QC Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                  {s.pole_id}
                </td>
                <td className="px-4 py-3 text-slate-700">{s.site_name ?? '—'}</td>
                <td className="px-4 py-3 text-slate-700">{s.recommended_wattage ?? '—'}</td>
                <td className="px-4 py-3 text-slate-700">{s.shading_status ?? '—'}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                    {s.review_status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
