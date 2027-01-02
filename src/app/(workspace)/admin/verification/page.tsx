import Link from 'next/link';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function VerificationPage() {
  await requireAdmin();
  const supabase = await createClient();

  const [{ data: pendingSurveys }, { data: pendingConsignments }] = await Promise.all([
    supabase
      .from('surveys')
      .select('id, pole_id, site_name, review_status, captured_at, project_id')
      .in('review_status', ['submitted', 'under_review'])
      .order('captured_at', { ascending: false })
      .limit(100),
    supabase
      .from('consignments')
      .select('id, consignment_number, status, created_at')
      .in('status', ['pending', 'draft', 'submitted'])
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Verification Queue</h1>
        <p className="text-sm text-slate-500">
          Pending survey submissions and consignments awaiting admin verification.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
            Pending Surveys
          </p>
          <p className="mt-1 text-3xl font-black text-amber-950">
            {(pendingSurveys ?? []).length}
          </p>
          <Link
            href="/admin/surveys"
            className="mt-3 inline-block text-xs font-semibold text-amber-800 underline"
          >
            Open Surveys &amp; Review →
          </Link>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-sky-800">
            Pending Consignments
          </p>
          <p className="mt-1 text-3xl font-black text-sky-950">
            {(pendingConsignments ?? []).length}
          </p>
          <Link
            href="/admin/consignments"
            className="mt-3 inline-block text-xs font-semibold text-sky-800 underline"
          >
            Open Consignments →
          </Link>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-4 py-3 text-sm font-bold text-slate-900">
          Pending Survey Submissions
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Pole ID</th>
              <th className="px-4 py-3">Site</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Captured</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(pendingSurveys ?? []).length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                  All surveys are verified.
                </td>
              </tr>
            ) : (
              (pendingSurveys ?? []).map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                    {s.pole_id}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{s.site_name ?? '—'}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                      {s.review_status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {s.captured_at ? new Date(s.captured_at).toLocaleString('en-IN') : '—'}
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
