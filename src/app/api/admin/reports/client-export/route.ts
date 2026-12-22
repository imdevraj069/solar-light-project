import { NextResponse } from 'next/server';
import { getSessionContext } from '@/lib/auth/dal';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export interface ClientExportRow {
  srNo: number;
  id: string;
  poleId: string;
  projectId: string | null;
  projectName: string;
  projectCode: string;
  surveyorName: string;
  villageName: string;
  latitude: number;
  longitude: number;
  coordsLabel: string;
  gmapUrl: string;
  consultedBy: string;
  remarks: string;
  reviewStatus: string;
  preInstallUrl: string;
  foundationUrl: string;
  duringInstallUrl: string;
  finalWorkingUrl: string;
}

function toDriveUrl(
  driveWebViewLink?: string | null,
  driveFileId?: string | null
): string {
  if (driveWebViewLink && driveWebViewLink.startsWith('http')) {
    return driveWebViewLink;
  }
  if (driveFileId) {
    return `https://drive.google.com/file/d/${driveFileId}/view`;
  }
  return '';
}

function classifyStage(
  stageName: string | null | undefined,
  stageCode?: string | null
): 'foundation' | 'final' | 'during' | null {
  const text = `${stageCode ?? ''} ${stageName ?? ''}`.toLowerCase();
  if (!text.trim()) return null;
  if (text.includes('foundation') || text.includes('excavat') || text.includes('pit')) {
    return 'foundation';
  }
  if (
    text.includes('final') ||
    text.includes('working') ||
    text.includes('evening') ||
    text.includes('commission') ||
    text.includes('qc')
  ) {
    return 'final';
  }
  if (
    text.includes('hydra') ||
    text.includes('erection') ||
    text.includes('during') ||
    text.includes('brand') ||
    text.includes('install')
  ) {
    return 'during';
  }
  return null;
}

export async function GET(req: Request) {
  const session = await getSessionContext();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  const isAdmin =
    session.roles.includes('super_admin') || session.roles.includes('admin');
  if (!isAdmin) {
    return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
  }

  const url = new URL(req.url);
  const projectId = url.searchParams.get('projectId') || '';
  const status = url.searchParams.get('status') || 'all';
  const village = url.searchParams.get('village') || '';

  const admin = createAdminClient();

  let surveyQuery = admin
    .from('surveys')
    .select(
      'id, project_id, pole_id, agent_id, agent_name, village_name, latitude, longitude, remarks, review_status, captured_at, projects(name, code)'
    )
    .order('pole_id', { ascending: true });

  if (projectId && projectId !== 'all') {
    surveyQuery = surveyQuery.eq('project_id', projectId);
  }
  if (status === 'approved') {
    surveyQuery = surveyQuery.eq('review_status', 'approved');
  } else if (status === 'pending') {
    surveyQuery = surveyQuery.in('review_status', ['submitted', 'under_review']);
  }
  if (village && village !== 'all') {
    surveyQuery = surveyQuery.eq('village_name', village);
  }

  const { data: surveys, error: surveyErr } = await surveyQuery;
  if (surveyErr) {
    return NextResponse.json({ error: surveyErr.message }, { status: 500 });
  }

  const surveyList = surveys ?? [];
  const surveyIds = surveyList.map((s) => s.id as string);
  const agentIds = Array.from(
    new Set(surveyList.map((s) => s.agent_id as string | null).filter(Boolean))
  ) as string[];

  const [mediaRes, tasksRes, profilesRes] = await Promise.all([
    surveyIds.length
      ? admin
          .from('survey_media')
          .select('survey_id, drive_file_id, drive_web_view_link, created_at')
          .in('survey_id', surveyIds)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    surveyIds.length
      ? admin
          .from('installation_tasks')
          .select(
            'id, survey_id, stage_name, definition_id, installation_task_definitions(stage_code, stage_name), installation_evidence(drive_file_id, created_at)'
          )
          .in('survey_id', surveyIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    agentIds.length
      ? admin.from('profiles').select('id, full_name, email').in('id', agentIds)
      : Promise.resolve({
          data: [] as Array<{ id: string; full_name: string | null; email: string | null }>,
        }),
  ]);

  const mediaMap = new Map<string, string>();
  for (const m of mediaRes.data ?? []) {
    const sid = m.survey_id as string;
    if (!mediaMap.has(sid)) {
      const link = toDriveUrl(
        m.drive_web_view_link as string | null,
        m.drive_file_id as string | null
      );
      if (link) mediaMap.set(sid, link);
    }
  }

  const profileMap = new Map<string, { full_name: string | null; email: string | null }>();
  for (const p of profilesRes.data ?? []) {
    profileMap.set(p.id, { full_name: p.full_name, email: p.email });
  }

  const stageEvidenceMap = new Map<
    string,
    { foundation: string; during: string; final: string }
  >();

  for (const t of tasksRes.data ?? []) {
    const sid = t.survey_id as string;
    const defRaw = t.installation_task_definitions;
    const def = (Array.isArray(defRaw) ? defRaw[0] : defRaw) as {
      stage_code?: string | null;
      stage_name?: string | null;
    } | null;

    const bucket = classifyStage(
      (t.stage_name as string | null) ?? def?.stage_name,
      def?.stage_code
    );
    if (!bucket) continue;

    const evList = (t.installation_evidence as Array<{
      drive_file_id: string | null;
      created_at?: string;
    }>) ?? [];
    if (evList.length === 0) continue;

    const sorted = [...evList].sort((a, b) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
    );
    const link = toDriveUrl(null, sorted[0]?.drive_file_id);
    if (!link) continue;

    if (!stageEvidenceMap.has(sid)) {
      stageEvidenceMap.set(sid, { foundation: '', during: '', final: '' });
    }
    const entry = stageEvidenceMap.get(sid)!;
    if (!entry[bucket]) entry[bucket] = link;
  }

  const rows: ClientExportRow[] = surveyList.map((s, idx) => {
    const lat = Number(s.latitude ?? 0);
    const lng = Number(s.longitude ?? 0);
    const prof = s.agent_id ? profileMap.get(s.agent_id as string) : undefined;
    const agentName =
      (s.agent_name as string | null)?.trim() ||
      prof?.full_name?.trim() ||
      prof?.email?.trim() ||
      '—';
    const projRaw = s.projects;
    const proj = (Array.isArray(projRaw) ? projRaw[0] : projRaw) as {
      name?: string;
      code?: string;
    } | null;
    const stageEv = stageEvidenceMap.get(s.id as string);

    return {
      srNo: idx + 1,
      id: s.id as string,
      poleId: (s.pole_id as string | null) || '—',
      projectId: (s.project_id as string | null) ?? null,
      projectName: proj?.name ?? 'Unassigned Project',
      projectCode: proj?.code ?? '—',
      surveyorName: agentName,
      villageName: (s.village_name as string | null)?.trim() || '—',
      latitude: lat,
      longitude: lng,
      coordsLabel: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      gmapUrl: `https://www.google.com/maps?q=${lat},${lng}`,
      consultedBy: agentName,
      remarks: (s.remarks as string | null)?.trim() || '',
      reviewStatus: (s.review_status as string | null) || 'submitted',
      preInstallUrl: mediaMap.get(s.id as string) ?? '',
      foundationUrl: stageEv?.foundation ?? '',
      duringInstallUrl: stageEv?.during ?? '',
      finalWorkingUrl: stageEv?.final ?? '',
    };
  });

  const villages = Array.from(
    new Set(rows.map((r) => r.villageName).filter((v) => v && v !== '—'))
  ).sort();

  const missingPreInstall = rows.filter((r) => !r.preInstallUrl).length;
  const approvedCount = rows.filter((r) => r.reviewStatus === 'approved').length;

  return NextResponse.json({
    rows,
    villages,
    summary: {
      total: rows.length,
      approved: approvedCount,
      missingPreInstall,
    },
  });
}
