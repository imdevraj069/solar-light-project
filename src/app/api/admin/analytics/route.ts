import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

type RangeKey = '7d' | '30d' | '90d' | 'all';

function getStartDate(range: RangeKey): string | null {
  if (range === 'all') return null;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawRange = searchParams.get('range');
  const range: RangeKey =
    rawRange === '7d' || rawRange === '30d' || rawRange === '90d' || rawRange === 'all'
      ? rawRange
      : 'all';
  const projectId = searchParams.get('projectId') || null;
  const startIso = getStartDate(range);

  const admin = createAdminClient();

  const { data: roles } = await admin
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id)
    .eq('status', 'active');
  const isAdmin = (roles ?? []).some(
    (r) => r.role === 'admin' || r.role === 'super_admin'
  );
  if (!isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let surveysQuery = admin
    .from('surveys')
    .select('id, review_status, captured_at, project_id, village_name');
  if (startIso) surveysQuery = surveysQuery.gte('captured_at', startIso);
  if (projectId) surveysQuery = surveysQuery.eq('project_id', projectId);

  const [
    { data: projects },
    { data: clusters },
    { data: surveys },
    { data: consignments },
    { data: trips },
    { data: profiles },
    { data: trackingRows },
    { data: agentRoles },
  ] = await Promise.all([
    admin.from('projects').select('id, name').order('name', { ascending: true }),
    admin.from('clusters').select('id, name'),
    surveysQuery.order('captured_at', { ascending: true }).limit(10000),
    admin.from('consignments').select('id, status, created_at').limit(5000),
    admin
      .from('trips')
      .select('id, driver_id, vehicle_number, status, created_at')
      .order('created_at', { ascending: false })
      .limit(1000),
    admin.from('profiles').select('id, full_name, role'),
    admin.from('driver_tracking').select('driver_id, tracking_token, is_active'),
    admin.from('user_roles').select('user_id, role, status'),
  ]);

  const projectMap = new Map((projects ?? []).map((p) => [p.id, p.name]));
  const profileNameMap = new Map(
    (profiles ?? []).map((p) => [p.id, (p.full_name as string) || 'Driver'])
  );
  const trackingMap = new Map(
    (trackingRows ?? []).filter((t) => t.is_active).map((t) => [t.driver_id, t.tracking_token])
  );

  const surveyList = surveys ?? [];
  const totalSurveys = surveyList.length;
  let approvedSurveys = 0;
  let pendingSurveys = 0;
  let rejectedSurveys = 0;

  const dailyBuckets = new Map<
    string,
    { date: string; approved: number; pending: number; rejected: number; total: number }
  >();
  const projectCounts = new Map<string, { id: string; name: string; total: number; approved: number }>();
  const villageCounts = new Map<string, { name: string; total: number; approved: number }>();

  for (const s of surveyList) {
    const status = String(s.review_status || 'pending').toLowerCase();
    const isApproved = status === 'approved';
    const isRejected = status === 'rejected';
    if (isApproved) approvedSurveys++;
    else if (isRejected) rejectedSurveys++;
    else pendingSurveys++;

    const day = (s.captured_at || '').slice(0, 10) || 'Unknown';
    const b =
      dailyBuckets.get(day) ?? { date: day, approved: 0, pending: 0, rejected: 0, total: 0 };
    b.total++;
    if (isApproved) b.approved++;
    else if (isRejected) b.rejected++;
    else b.pending++;
    dailyBuckets.set(day, b);

    const pid = s.project_id || 'unassigned';
    const pName = (s.project_id && projectMap.get(s.project_id)) || 'Unassigned';
    const pc = projectCounts.get(pid) ?? { id: pid, name: pName, total: 0, approved: 0 };
    pc.total++;
    if (isApproved) pc.approved++;
    projectCounts.set(pid, pc);

    const vName = (s.village_name && String(s.village_name).trim()) || 'Unassigned';
    const vc = villageCounts.get(vName) ?? { name: vName, total: 0, approved: 0 };
    vc.total++;
    if (isApproved) vc.approved++;
    villageCounts.set(vName, vc);
  }

  const consignmentStatusMap = new Map<string, number>();
  for (const c of consignments ?? []) {
    const st = String(c.status || 'draft').toLowerCase();
    consignmentStatusMap.set(st, (consignmentStatusMap.get(st) ?? 0) + 1);
  }

  const activeTripsList = (trips ?? [])
    .filter((t) => t.status === 'active' || t.status === 'assigned')
    .slice(0, 12)
    .map((t) => ({
      id: t.id,
      vehicleNumber: t.vehicle_number || 'Unassigned',
      driverName: (t.driver_id && profileNameMap.get(t.driver_id)) || 'Driver',
      status: t.status,
      trackingToken: (t.driver_id && trackingMap.get(t.driver_id)) || null,
      createdAt: t.created_at,
    }));

  const driversFromRoles = (agentRoles ?? []).filter(
    (r) => r.role === 'driver' && r.status === 'active'
  ).length;
  const agentsFromRoles = (agentRoles ?? []).filter(
    (r) => r.role === 'agent' && r.status === 'active'
  ).length;
  const fallbackAgents = (profiles ?? []).filter((p) => p.role === 'agent').length;
  const fallbackDrivers = (profiles ?? []).filter((p) => p.role === 'driver').length;

  return NextResponse.json({
    range,
    projectId,
    generatedAt: new Date().toISOString(),
    projects: projects ?? [],
    kpis: {
      totalSurveys,
      approvedSurveys,
      pendingSurveys,
      rejectedSurveys,
      approvalRate: totalSurveys > 0 ? Math.round((approvedSurveys / totalSurveys) * 100) : 0,
      totalConsignments: (consignments ?? []).length,
      inTransitConsignments:
        (consignmentStatusMap.get('in_transit') ?? 0) +
        (consignmentStatusMap.get('assigned') ?? 0) +
        (consignmentStatusMap.get('dispatched') ?? 0),
      liveTrips: activeTripsList.length,
      activeDrivers: driversFromRoles || fallbackDrivers || (trackingRows ?? []).filter((t) => t.is_active).length,
      totalDrivers: driversFromRoles || fallbackDrivers || (trackingRows ?? []).length,
      totalAgents: agentsFromRoles || fallbackAgents,
      totalProjects: (projects ?? []).length,
      totalClusters: (clusters ?? []).length,
    },
    surveyTrend: Array.from(dailyBuckets.values()).sort((a, b) => a.date.localeCompare(b.date)),
    surveysByProject: Array.from(projectCounts.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 8),
    topVillages: Array.from(villageCounts.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 12),
    consignmentPipeline: Array.from(consignmentStatusMap.entries())
      .map(([status, count]) => ({
        status: status.replace(/_/g, ' '),
        count,
      }))
      .sort((a, b) => b.count - a.count),
    activeTrips: activeTripsList,
  });
}
