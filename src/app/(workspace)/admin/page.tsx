import { createClient } from '@/lib/supabase/server';
import {
  Users,
  MapPin,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowLeftRight,
} from 'lucide-react';
import Link from 'next/link';

export default async function AdminOverviewPage() {
  const supabase = await createClient();

  const [{ data: profiles }, { data: surveys }, { data: projects }] =
    await Promise.all([
      supabase.from('profiles').select('id, status'),
      supabase
        .from('surveys')
        .select('id, pole_id, site_name, review_status, captured_at, project_id')
        .order('captured_at', { ascending: false }),
      supabase.from('projects').select('id, name'),
    ]);

  const totalAgents = profiles?.length ?? 0;
  const activeAgents =
    profiles?.filter((p) => p.status === 'active').length ?? 0;

  const allSurveys = surveys ?? [];
  const totalSurveys = allSurveys.length;
  const approved = allSurveys.filter((s) => s.review_status === 'approved').length;
  const rejected = allSurveys.filter((s) => s.review_status === 'rejected').length;
  const shifting = allSurveys.filter(
    (s) => s.review_status === 'shifting_requested'
  ).length;
  const awaiting = allSurveys.filter(
    (s) => s.review_status === 'submitted' || s.review_status === 'under_review'
  ).length;

  const stats = [
    {
      label: 'Total Locations',
      value: totalSurveys,
      sub: `${projects?.length ?? 0} active projects`,
      icon: MapPin,
      color: 'text-amber-400',
    },
    {
      label: 'Active Agents',
      value: `${activeAgents} / ${totalAgents}`,
      sub: 'Field surveyors',
      icon: Users,
      color: 'text-sky-400',
    },
    {
      label: 'Awaiting Review',
      value: awaiting,
      sub: 'Submitted & under review',
      icon: Clock,
      color: 'text-yellow-400',
    },
    {
      label: 'Approved',
      value: approved,
      sub: 'Verified installations',
      icon: CheckCircle2,
      color: 'text-emerald-400',
    },
    {
      label: 'Shifting Requested',
      value: shifting,
      sub: 'Pending relocation',
      icon: ArrowLeftRight,
      color: 'text-purple-400',
    },
    {
      label: 'Rejected',
      value: rejected,
      sub: 'Did not pass review',
      icon: XCircle,
      color: 'text-red-400',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Operations Overview</h1>
        <p className="text-sm text-slate-400">
          Live metrics across all solar street light projects in Supabase.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-xl border border-slate-800 bg-slate-900 p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  {stat.label}
                </span>
                <Icon className={`h-5 w-5 ${stat.color}`} />
              </div>
              <p className="mt-2 text-3xl font-bold text-white">{stat.value}</p>
              <p className="mt-1 text-xs text-slate-500">{stat.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Latest Submissions */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-white">
            Latest Submissions
          </h2>
          <Link
            href="/admin/surveys"
            className="text-xs font-medium text-amber-400 hover:text-amber-300"
          >
            View all surveys →
          </Link>
        </div>

        {allSurveys.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No surveys submitted yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-800">
            {allSurveys.slice(0, 8).map((s) => {
              const proj = projects?.find((p) => p.id === s.project_id);
              return (
                <div
                  key={s.id}
                  className="py-3 flex items-center justify-between text-sm"
                >
                  <div>
                    <p className="font-medium text-white">
                      {s.pole_id}{' '}
                      <span className="text-slate-400 font-normal">
                        {s.site_name ? `· ${s.site_name}` : ''}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {proj?.name ?? 'Unassigned Project'} ·{' '}
                      {new Date(s.captured_at).toLocaleString()}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300 capitalize">
                    {s.review_status.replace('_', ' ')}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
