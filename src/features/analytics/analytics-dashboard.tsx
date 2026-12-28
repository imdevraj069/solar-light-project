'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
  Search,
  BarChart3,
  Table2,
  X,
  ArrowUpRight,
} from 'lucide-react';

type RangeKey = '7d' | '30d' | '90d' | 'all';

interface AnalyticsData {
  range: RangeKey;
  projectId: string | null;
  generatedAt?: string;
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
  surveyTrend: Array<{
    date: string;
    approved: number;
    pending: number;
    rejected: number;
    total: number;
  }>;
  surveysByProject: Array<{ id: string; name: string; total: number; approved: number }>;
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

const PIE_COLORS = ['#059669', '#2563eb', '#d97706', '#0f172a', '#64748b', '#e11d48'];

function DarkTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/95 px-3.5 py-2.5 text-xs text-white shadow-xl backdrop-blur-sm">
      {label && <p className="mb-1.5 font-mono text-[11px] font-semibold text-slate-300">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-300 capitalize">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color || '#f59e0b' }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-bold tabular-nums text-white">{entry.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsDashboard() {
  const [range, setRange] = useState<RangeKey>('all');
  const [projectId, setProjectId] = useState<string>('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [villageView, setVillageView] = useState<'chart' | 'table'>('chart');
  const [villageSearch, setVillageSearch] = useState('');
  const [tripSearch, setTripSearch] = useState('');
  const [series, setSeries] = useState({ approved: true, pending: true, rejected: true });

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

  const filteredVillages = useMemo(() => {
    const q = villageSearch.trim().toLowerCase();
    const list = data?.topVillages ?? [];
    if (!q) return list;
    return list.filter((v) => v.name.toLowerCase().includes(q));
  }, [data, villageSearch]);

  const filteredTrips = useMemo(() => {
    const q = tripSearch.trim().toLowerCase();
    const list = data?.activeTrips ?? [];
    if (!q) return list;
    return list.filter(
      (t) =>
        t.vehicleNumber.toLowerCase().includes(q) || t.driverName.toLowerCase().includes(q)
    );
  }, [data, tripSearch]);

  const selectedProjectName =
    (data?.projects ?? []).find((p) => p.id === projectId)?.name ?? null;

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ['Village', 'Total Surveys', 'Approved', 'Approval Rate (%)'],
      ...data.topVillages.map((v) => [
        v.name,
        String(v.total),
        String(v.approved),
        String(v.total > 0 ? Math.round((v.approved / v.total) * 100) : 0),
      ]),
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
    <div className="space-y-6 pb-8">
      {/* Command Bar Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Operations Analytics
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              Live Snapshot
            </span>
          </div>
          <p className="mt-0.5 text-sm text-slate-500">
            Survey velocity, consignment pipeline, village coverage, and active fleet telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            {(['7d', '30d', '90d', 'all'] as RangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold uppercase transition-all duration-200 ${
                  range === key
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 focus:border-amber-500 focus:outline-none"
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 active:scale-95"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 active:scale-95 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Active filter chip */}
      {selectedProjectName && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">Filtered by project:</span>
          <button
            type="button"
            onClick={() => setProjectId('')}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-semibold text-amber-800 transition hover:bg-amber-100"
          >
            {selectedProjectName}
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div
        className={`grid grid-cols-1 gap-4 transition-opacity duration-200 sm:grid-cols-2 xl:grid-cols-3 ${
          loading && data ? 'opacity-65' : 'opacity-100'
        }`}
      >
        <KpiCard
          title="Total Surveys"
          value={data?.kpis.totalSurveys}
          subtitle={`${data?.kpis.pendingSurveys ?? 0} pending review`}
          icon={ClipboardCheck}
          barColor="bg-amber-500"
          iconClass="bg-amber-50 text-amber-600"
          href="/admin/surveys"
          loading={loading && !data}
        />
        <KpiCard
          title="Approval Rate"
          value={data?.kpis.approvalRate}
          suffix="%"
          progress={data?.kpis.approvalRate}
          subtitle={`${data?.kpis.approvedSurveys ?? 0} approved · ${data?.kpis.rejectedSurveys ?? 0} rejected`}
          icon={CheckCircle2}
          barColor="bg-emerald-500"
          iconClass="bg-emerald-50 text-emerald-600"
          href="/admin/surveys"
          loading={loading && !data}
        />
        <KpiCard
          title="Consignments"
          value={data?.kpis.totalConsignments}
          progress={
            data && data.kpis.totalConsignments > 0
              ? Math.round((data.kpis.inTransitConsignments / data.kpis.totalConsignments) * 100)
              : 0
          }
          subtitle={`${data?.kpis.inTransitConsignments ?? 0} assigned / in transit`}
          icon={Package}
          barColor="bg-blue-600"
          iconClass="bg-blue-50 text-blue-600"
          href="/admin/consignments"
          loading={loading && !data}
        />
        <KpiCard
          title="Live Trips Now"
          value={data?.kpis.liveTrips}
          subtitle="Active & assigned dispatches"
          icon={Truck}
          barColor="bg-emerald-600"
          iconClass="bg-emerald-50 text-emerald-700"
          href="/admin/drivers"
          loading={loading && !data}
        />
        <KpiCard
          title="Drivers & Agents"
          value={data ? `${data.kpis.activeDrivers} / ${data.kpis.totalAgents}` : undefined}
          subtitle="Active field drivers · Survey agents"
          icon={Users}
          barColor="bg-slate-800"
          iconClass="bg-slate-100 text-slate-700"
          href="/admin/agents"
          loading={loading && !data}
        />
        <KpiCard
          title="Projects & Clusters"
          value={data ? `${data.kpis.totalProjects} / ${data.kpis.totalClusters}` : undefined}
          subtitle="Active projects · Mapped clusters"
          icon={FolderKanban}
          barColor="bg-amber-600"
          iconClass="bg-amber-50 text-amber-700"
          href="/admin/projects"
          loading={loading && !data}
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Survey Trend */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Survey Submissions Over Time</h2>
              <p className="text-xs text-slate-500">Toggle status series to isolate trends</p>
            </div>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { key: 'approved', label: 'Approved', activeCls: 'bg-emerald-600 text-white' },
                  { key: 'pending', label: 'Pending', activeCls: 'bg-amber-500 text-white' },
                  { key: 'rejected', label: 'Rejected', activeCls: 'bg-rose-500 text-white' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSeries((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    series[item.key]
                      ? item.activeCls
                      : 'bg-slate-100 text-slate-400 hover:text-slate-600'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="h-64 w-full">
            {data && data.surveyTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.surveyTrend}>
                  <defs>
                    <linearGradient id="gradApproved" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="gradPending" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="gradRejected" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#e11d48" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#e11d48" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip content={<DarkTooltip />} />
                  {series.approved && (
                    <Area
                      type="linear"
                      dataKey="approved"
                      stroke="#059669"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#059669', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                      fill="url(#gradApproved)"
                      name="Approved"
                    />
                  )}
                  {series.pending && (
                    <Area
                      type="linear"
                      dataKey="pending"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#f59e0b', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                      fill="url(#gradPending)"
                      name="Pending"
                    />
                  )}
                  {series.rejected && (
                    <Area
                      type="linear"
                      dataKey="rejected"
                      stroke="#e11d48"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#e11d48', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                      fill="url(#gradRejected)"
                      name="Rejected"
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart label={loading ? 'Loading trend…' : 'No survey data for this range'} />
            )}
          </div>
        </div>

        {/* Surveys by Project (Click to Filter!) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900">Surveys by Project</h2>
            <p className="text-xs text-slate-500">Click any project bar to filter the dashboard</p>
          </div>
          <div className="h-64 w-full">
            {data && data.surveysByProject.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.surveysByProject} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} axisLine={false} tickLine={false} />
                  <YAxis dataKey="name" type="category" width={130} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip content={<DarkTooltip />} />
                  <Bar
                    dataKey="total"
                    fill="#2563eb"
                    radius={[0, 6, 6, 0]}
                    name="Total"
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const id = (entry as unknown as { id?: string })?.id;
                      if (id && id !== 'unassigned') setProjectId(id);
                    }}
                  />
                  <Bar
                    dataKey="approved"
                    fill="#059669"
                    radius={[0, 6, 6, 0]}
                    name="Approved"
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const id = (entry as unknown as { id?: string })?.id;
                      if (id && id !== 'unassigned') setProjectId(id);
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart label={loading ? 'Loading projects…' : 'No project data yet'} />
            )}
          </div>
        </div>

        {/* Consignment Pipeline Donut */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900">Consignment Pipeline</h2>
            <p className="text-xs text-slate-500">Live distribution across dispatch statuses</p>
          </div>
          {data && data.consignmentPipeline.length > 0 ? (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
              <div className="relative h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.consignmentPipeline}
                      dataKey="count"
                      nameKey="status"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={88}
                      paddingAngle={3}
                    >
                      {data.consignmentPipeline.map((entry, idx) => (
                        <Cell key={entry.status} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<DarkTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {data.kpis.totalConsignments}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">Total</span>
                </div>
              </div>
              <div className="space-y-2.5">
                {data.consignmentPipeline.map((row, idx) => {
                  const pct =
                    data.kpis.totalConsignments > 0
                      ? Math.round((row.count / data.kpis.totalConsignments) * 100)
                      : 0;
                  return (
                    <div key={row.status} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 font-medium capitalize text-slate-700">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                          />
                          {row.status}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {row.count} <span className="text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: PIE_COLORS[idx % PIE_COLORS.length],
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="h-56">
              <EmptyChart label={loading ? 'Loading pipeline…' : 'No consignments yet'} />
            </div>
          )}
        </div>

        {/* Village Leaderboard (Chart / Table Toggle) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Top Villages by Surveys</h2>
              <p className="text-xs text-slate-500">Switch between visual bars and sortable stats</p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setVillageView('chart')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  villageView === 'chart' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                <BarChart3 className="h-3 w-3" /> Chart
              </button>
              <button
                type="button"
                onClick={() => setVillageView('table')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  villageView === 'table' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                <Table2 className="h-3 w-3" /> Table
              </button>
            </div>
          </div>

          {villageView === 'chart' ? (
            <div className="h-56 w-full">
              {data && data.topVillages.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.topVillages.slice(0, 8)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 10, fill: '#475569' }}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                      height={50}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip content={<DarkTooltip />} />
                    <Bar dataKey="total" fill="#d97706" radius={[6, 6, 0, 0]} name="Total" />
                    <Bar dataKey="approved" fill="#059669" radius={[6, 6, 0, 0]} name="Approved" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart label={loading ? 'Loading villages…' : 'No village data yet'} />
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={villageSearch}
                  onChange={(e) => setVillageSearch(e.target.value)}
                  placeholder="Filter villages…"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-amber-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="max-h-48 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-white">
                    <tr className="border-b border-slate-200 font-semibold uppercase text-slate-500">
                      <th className="py-2 pr-2">Village</th>
                      <th className="py-2 pr-2 text-right">Total</th>
                      <th className="py-2 pr-2 text-right">Approved</th>
                      <th className="py-2 text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredVillages.map((v) => {
                      const rate = v.total > 0 ? Math.round((v.approved / v.total) * 100) : 0;
                      return (
                        <tr key={v.name} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-medium text-slate-800">{v.name}</td>
                          <td className="py-2 pr-2 text-right font-mono tabular-nums text-slate-700">{v.total}</td>
                          <td className="py-2 pr-2 text-right font-mono tabular-nums text-emerald-700">{v.approved}</td>
                          <td className="py-2 text-right font-mono tabular-nums font-semibold text-slate-900">{rate}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Operations Feed */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Active &amp; Assigned Trips</h2>
            <p className="text-xs text-slate-500">Direct entry into live GPS fleet telemetry</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={tripSearch}
                onChange={(e) => setTripSearch(e.target.value)}
                placeholder="Search vehicle or driver…"
                className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-amber-500 focus:bg-white focus:outline-none"
              />
            </div>
            <Link
              href="/admin/surveys"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
            >
              Review {data?.kpis.pendingSurveys ?? 0} Pending
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {filteredTrips.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                  <th className="py-2.5 pr-4">Vehicle</th>
                  <th className="py-2.5 pr-4">Driver</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Live Map</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTrips.map((trip) => (
                  <tr key={trip.id} className="transition hover:bg-slate-50">
                    <td className="py-3 pr-4">
                      <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs font-bold text-slate-900">
                        {trip.vehicleNumber}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-medium text-slate-700">{trip.driverName}</td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                          trip.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {trip.status === 'active' && (
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                        )}
                        {trip.status}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      {trip.trackingToken ? (
                        <Link
                          href={`/track/${trip.trackingToken}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 active:scale-95"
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
            No matching active or assigned trips.
          </p>
        )}
      </div>
    </div>
  );
}

function KpiCard({
  title,
  value,
  suffix = '',
  progress,
  subtitle,
  icon: Icon,
  barColor,
  iconClass,
  href,
  loading,
}: {
  title: string;
  value: string | number | undefined;
  suffix?: string;
  progress?: number;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  barColor: string;
  iconClass: string;
  href: string;
  loading?: boolean;
}) {
  return (
    <Link
      href={href}
      className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
    >
      <div className={`absolute inset-x-0 top-0 h-1 ${barColor}`} />
      <div className="flex items-start justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
          {loading ? (
            <div className="mt-2 h-8 w-20 animate-pulse rounded-lg bg-slate-200" />
          ) : (
            <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {value ?? '—'}
              {value !== undefined && suffix}
            </p>
          )}
          {typeof progress === 'number' && !loading && (
            <div className="mt-2 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
              />
            </div>
          )}
          <p className="mt-1.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className={`rounded-xl p-2.5 transition-transform duration-200 group-hover:scale-105 ${iconClass}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </Link>
  );
}

function EmptyChart({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
      {label}
    </div>
  );
}
