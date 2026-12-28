'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  ClipboardCheck,
  CheckCircle2,
  Package,
  Truck,
  Users,
  FolderKanban,
  Download,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';

type RangeKey = '7d' | '30d' | '90d' | 'all';

interface AnalyticsData {
  range: RangeKey;
  projectId: string | null;
  projects: Array<{ id: string; name: string }>;
  kpis: {
    totalSurveys: number;
    approvedSurveys: number;
    pendingSurveys: number;
    rejectedSurveys: number;
    approvalRate: number;
    totalConsignments: number;
    inTransitConsignments: number;
    liveTrips: number;
    activeDrivers: number;
    totalDrivers: number;
    totalAgents: number;
    totalProjects: number;
    totalClusters: number;
  };
  surveyTrend: Array<{ date: string; approved: number; pending: number; rejected: number; total: number }>;
  surveysByProject: Array<{ name: string; total: number; approved: number }>;
  topVillages: Array<{ name: string; total: number; approved: number }>;
  consignmentPipeline: Array<{ status: string; count: number }>;
  activeTrips: Array<{
    id: string;
    vehicleNumber: string;
    driverName: string;
    status: string;
    trackingToken: string | null;
    createdAt: string;
  }>;
}

const PIE_COLORS = ['#059669', '#f59e0b', '#2563eb', '#6366f1', '#64748b', '#ef4444'];

export function AnalyticsDashboard() {
  const [range, setRange] = useState<RangeKey>('30d');
  const [projectId, setProjectId] = useState<string>('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ range });
      if (projectId) qs.set('projectId', projectId);
      const res = await fetch(`/api/admin/analytics?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load analytics');
      setData((await res.json()) as AnalyticsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics');
    } finally {
      setLoading(false);
    }
  }, [range, projectId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ['Village', 'Total Surveys', 'Approved'],
      ...data.topVillages.map((v) => [v.name, String(v.total), String(v.approved)]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solar-analytics-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Analytics Dashboard</h1>
          <p className="text-sm text-slate-500">
            Survey performance, consignment pipeline, and live fleet snapshot.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
            {(['7d', '30d', '90d', 'all'] as RangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold uppercase transition ${
                  range === key
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-amber-500 focus:outline-none"
          >
            <option value="">All Projects</option>
            {(data?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          title="Total Surveys"
          value={data?.kpis.totalSurveys ?? '—'}
          subtitle={`${data?.kpis.pendingSurveys ?? 0} pending review`}
          icon={ClipboardCheck}
          accent="bg-amber-50 text-amber-600"
        />
        <KpiCard
          title="Approval Rate"
          value={data ? `${data.kpis.approvalRate}%` : '—'}
          subtitle={`${data?.kpis.approvedSurveys ?? 0} approved · ${data?.kpis.rejectedSurveys ?? 0} rejected`}
          icon={CheckCircle2}
          accent="bg-emerald-50 text-emerald-600"
        />
        <KpiCard
          title="Consignments"
          value={data?.kpis.totalConsignments ?? '—'}
          subtitle={`${data?.kpis.inTransitConsignments ?? 0} assigned / in transit`}
          icon={Package}
          accent="bg-blue-50 text-blue-600"
        />
        <KpiCard
          title="Live Trips Now"
          value={data?.kpis.liveTrips ?? '—'}
          subtitle="Active & assigned dispatches"
          icon={Truck}
          accent="bg-indigo-50 text-indigo-600"
        />
        <KpiCard
          title="Drivers & Agents"
          value={data ? `${data.kpis.activeDrivers} / ${data.kpis.totalAgents}` : '—'}
          subtitle={`Active drivers (${data?.kpis.totalDrivers ?? 0} total) · Field agents`}
          icon={Users}
          accent="bg-violet-50 text-violet-600"
        />
        <KpiCard
          title="Projects & Clusters"
          value={data ? `${data.kpis.totalProjects} / ${data.kpis.totalClusters}` : '—'}
          subtitle="Active projects · Mapped clusters"
          icon={FolderKanban}
          accent="bg-slate-100 text-slate-700"
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Survey Submissions Over Time</h2>
          <p className="mb-4 text-xs text-slate-500">Approved vs. pending submissions per day</p>
          <div className="h-64 w-full">
            {data && data.surveyTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.surveyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Area type="monotone" dataKey="approved" stackId="1" stroke="#059669" fill="#d1fae5" name="Approved" />
                  <Area type="monotone" dataKey="pending" stackId="1" stroke="#f59e0b" fill="#fef3c7" name="Pending" />
                  <Area type="monotone" dataKey="rejected" stackId="1" stroke="#ef4444" fill="#fee2e2" name="Rejected" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart label={loading ? 'Loading trend…' : 'No survey data for this range'} />
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Surveys by Project</h2>
          <p className="mb-4 text-xs text-slate-500">Total vs. approved surveys per project</p>
          <div className="h-64 w-full">
            {data && data.surveysByProject.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.surveysByProject} layout="vertical" margin={{ left: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                  <YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="total" fill="#3b82f6" radius={[0, 4, 4, 0]} name="Total" />
                  <Bar dataKey="approved" fill="#10b981" radius={[0, 4, 4, 0]} name="Approved" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart label={loading ? 'Loading projects…' : 'No project data yet'} />
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Consignment Pipeline</h2>
          <p className="mb-4 text-xs text-slate-500">Distribution across dispatch statuses</p>
          <div className="h-64 w-full">
            {data && data.consignmentPipeline.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.consignmentPipeline}
                    dataKey="count"
                    nameKey="status"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={88}
                    paddingAngle={2}
                  >
                    {data.consignmentPipeline.map((entry, idx) => (
                      <Cell key={entry.status} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart label={loading ? 'Loading pipeline…' : 'No consignments yet'} />
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Top Villages by Surveys</h2>
          <p className="mb-4 text-xs text-slate-500">Highest-volume villages in selected period</p>
          <div className="h-64 w-full">
            {data && data.topVillages.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.topVillages}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={55} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="total" fill="#f59e0b" radius={[4, 4, 0, 0]} name="Surveys" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart label={loading ? 'Loading villages…' : 'No village data yet'} />
            )}
          </div>
        </div>
      </div>

      {/* Live Operations Feed */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Active & Assigned Trips</h2>
            <p className="text-xs text-slate-500">Jump straight into live GPS tracking</p>
          </div>
          <Link
            href="/admin/surveys"
            className="text-xs font-semibold text-amber-600 hover:text-amber-700"
          >
            Review {data?.kpis.pendingSurveys ?? 0} Pending Surveys →
          </Link>
        </div>
        {data && data.activeTrips.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                  <th className="py-2 pr-4">Vehicle</th>
                  <th className="py-2 pr-4">Driver</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Live Map</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.activeTrips.map((trip) => (
                  <tr key={trip.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-slate-900">
                      {trip.vehicleNumber}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">{trip.driverName}</td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                          trip.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {trip.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      {trip.trackingToken ? (
                        <Link
                          href={`/track/${trip.trackingToken}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                        >
                          Track Live
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-400">No link</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-slate-500">
            No active or assigned trips right now.
          </p>
        )}
      </div>
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon: Icon,
  accent,
}: {
  title: string;
  value: string | number;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className={`rounded-xl p-2.5 ${accent}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

function EmptyChart({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
      {label}
    </div>
  );
}
