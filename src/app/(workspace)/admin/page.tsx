import { createClient } from '@/lib/supabase/server';
import {
  Users,
  MapPin,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowLeftRight,
  ArrowUpRight,
  FolderKanban,
} from 'lucide-react';
import Link from 'next/link';

export default async function AdminOverviewPage() {
  const supabase = await createClient();

  const [{ data: profiles }, { data: surveys }, { data: projects }] =
    await Promise.all([
      supabase.from('profiles').select('id, status, role').eq('role', 'agent'),
      supabase
        .from('surveys')
        .select('id, pole_id, site_name, review_status, captured_at, project_id')
        .order('captured_at', { ascending: false }),
      supabase.from('projects').select('id, name, code'),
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
      badge: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    {
      label: 'Active Agents',
      value: `${activeAgents} / ${totalAgents}`,
      sub: 'Field surveyors',
      icon: Users,
      badge: 'bg-sky-50 text-sky-700 border-sky-200',
    },
    {
      label: 'Awaiting Review',
      value: awaiting,
      sub: 'Submitted & under review',
      icon: Clock,
      badge: 'bg-yellow-50 text-yellow-700 border-yellow-200',
    },
    {
      label: 'Approved',
      value: approved,
      sub: 'Verified installations',
      icon: CheckCircle2,
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    {
      label: 'Shifting Requested',
      value: shifting,
      sub: 'Pending relocation',
      icon: ArrowLeftRight,
      badge: 'bg-purple-50 text-purple-700 border-purple-200',
    },
    {
      label: 'Rejected',
      value: rejected,
      sub: 'Did not pass review',
      icon: XCircle,
      badge: 'bg-red-50 text-red-700 border-red-200',
    },
  ];

  const statusPill = (status: string) => {
    switch (status) {
      case 'approved':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'rejected':
        return 'bg-red-50 text-red-700 border-red-200';
      case 'shifting_requested':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      default:
        return 'bg-amber-50 text-amber-800 border-amber-200';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Operations Overview
          </h1>
          <p className="text-sm text-slate-500">
            Live metrics across all solar street light projects.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/locations"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 shadow-xs"
          >
            <MapPin className="h-3.5 w-3.5 text-amber-600" />
            Open Map
          </Link>
          <Link
            href="/admin/surveys"
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-2 text-xs font-semibold text-slate-950 shadow-xs"
          >
            Review Surveys
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  {stat.label}
                </span>
                <span
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${stat.badge}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                {stat.value}
              </p>
              <p className="mt-1 text-xs text-slate-500">{stat.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Projects & Latest Submissions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-amber-600" />
              Active Projects
            </h2>
            <Link
              href="/admin/projects"
              className="text-xs font-medium text-amber-700 hover:underline"
            >
              Manage →
            </Link>
          </div>
          {!projects || projects.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No projects created yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {projects.map((p) => {
                const count = allSurveys.filter((s) => s.project_id === p.id).length;
                return (
                  <div key={p.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-slate-900">{p.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{p.code}</p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700 tabular-nums">
                      {count} sites
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Latest Submissions
            </h2>
            <Link
              href="/admin/surveys"
              className="text-xs font-medium text-amber-700 hover:underline"
            >
              View all →
            </Link>
          </div>

          {allSurveys.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No surveys submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {allSurveys.slice(0, 8).map((s) => {
                const proj = projects?.find((p) => p.id === s.project_id);
                return (
                  <div
                    key={s.id}
                    className="py-3 flex items-center justify-between text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">
                        {s.pole_id}{' '}
                        <span className="text-slate-500 font-normal">
                          {s.site_name ? `· ${s.site_name}` : ''}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {proj?.name ?? 'Unassigned Project'} ·{' '}
                        {new Date(s.captured_at).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${statusPill(s.review_status)}`}
                    >
                      {s.review_status.replace('_', ' ')}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
