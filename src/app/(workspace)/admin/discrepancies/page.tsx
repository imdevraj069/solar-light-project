import Link from 'next/link';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function DiscrepanciesPage() {
  await requireAdmin();
  const supabase = await createClient();

  const { data: flagged } = await supabase
    .from('surveys')
    .select('id, pole_id, site_name, review_status, remarks, captured_at')
    .in('review_status', ['rejected', 'shifting_requested'])
    .order('captured_at', { ascending: false })
    .limit(150);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Discrepancies</h1>
          <p className="text-sm text-slate-500">
            Rejected sites and shifting requests requiring follow-up resolution.
          </p>
        </div>
        <Link
          href="/admin/surveys"
          className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
        >
          Review in Surveys
        </Link>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Pole ID</th>
              <th className="px-4 py-3">Site</th>
              <th className="px-4 py-3">Issue Status</th>
              <th className="px-4 py-3">Remarks</th>
              <th className="px-4 py-3">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(flagged ?? []).length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                  No open discrepancies found.
                </td>
              </tr>
            ) : (
              (flagged ?? []).map((item) => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                    {item.pole_id}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{item.site_name ?? '—'}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        item.review_status === 'rejected'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-purple-100 text-purple-800'
                      }`}
                    >
                      {item.review_status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{item.remarks ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {item.captured_at
                      ? new Date(item.captured_at).toLocaleDateString('en-IN')
                      : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
