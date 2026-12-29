import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data: roles } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .eq("status", "active");
  const isAdmin = (roles ?? []).some((r) => r.role === "admin" || r.role === "super_admin");
  if (!isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id: agentId } = await context.params;
  const { searchParams } = new URL(req.url);
  const dateParam = searchParams.get("date"); // YYYY-MM-DD

  const [profileRes, shiftsRes, surveysRes] = await Promise.all([
    admin
      .from("profiles")
      .select("id, full_name, email, phone, role, status, created_at")
      .eq("id", agentId)
      .maybeSingle(),
    admin
      .from("agent_shifts")
      .select("id, project_id, status, started_at, ended_at, start_lat, start_lng, end_lat, end_lng, total_distance_km, surveys_count, projects(id, name, code)")
      .eq("agent_id", agentId)
      .order("started_at", { ascending: false })
      .limit(100),
    admin
      .from("surveys")
      .select("id, project_id, village_name, pole_id, site_name, latitude, longitude, review_status, rejection_reason, admin_note, required_action, created_at, projects(id, name, code)")
      .eq("agent_id", agentId)
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  if (!profileRes.data) {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  const shifts = shiftsRes.data ?? [];
  const surveys = surveysRes.data ?? [];

  // Aggregate surveys project-wise
  const projectMap = new Map<string, { project_id: string; name: string; code: string; total: number; approved: number; pending: number; rejected: number }>();
  for (const s of surveys) {
    const p = Array.isArray(s.projects) ? s.projects[0] : s.projects;
    const pid = s.project_id as string;
    const cur = projectMap.get(pid) ?? {
      project_id: pid,
      name: (p?.name as string) || pid.slice(0, 8),
      code: (p?.code as string) || "",
      total: 0,
      approved: 0,
      pending: 0,
      rejected: 0,
    };
    cur.total += 1;
    if (s.review_status === "approved") cur.approved += 1;
    else if (s.review_status === "rejected") cur.rejected += 1;
    else cur.pending += 1;
    projectMap.set(pid, cur);
  }

  // Convert UTC timestamps to IST (Asia/Kolkata) YYYY-MM-DD so 12:00–5:29 AM IST stays on today's date
  const toIstDate = (iso: string) =>
    new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  // Filter shifts by dateParam (default: most recent shift's IST date)
  const availableDates = Array.from(
    new Set(shifts.map((sh) => toIstDate(String(sh.started_at))))
  );
  const selectedDate = dateParam || availableDates[0] || toIstDate(new Date().toISOString());
  const dayShifts = shifts.filter((sh) => toIstDate(String(sh.started_at)) === selectedDate);
  const dayShiftIds = dayShifts.map((sh) => sh.id as string);

  let points: Array<{ lat: number; lng: number; accuracy_m: number | null; speed_mps: number | null; recorded_at: string; shift_id: string }> = [];
  if (dayShiftIds.length > 0) {
    const { data: pts } = await admin
      .from("agent_location_points")
      .select("shift_id, lat, lng, accuracy_m, speed_mps, recorded_at")
      .in("shift_id", dayShiftIds)
      .order("recorded_at", { ascending: true })
      .limit(2000);
    points = (pts ?? []).map((pt) => ({
      shift_id: pt.shift_id as string,
      lat: Number(pt.lat),
      lng: Number(pt.lng),
      accuracy_m: pt.accuracy_m != null ? Number(pt.accuracy_m) : null,
      speed_mps: pt.speed_mps != null ? Number(pt.speed_mps) : null,
      recorded_at: pt.recorded_at as string,
    }));
  }

  const dayDistanceKm = Number(
    dayShifts.reduce((acc, sh) => acc + Number(sh.total_distance_km || 0), 0).toFixed(2)
  );

  return NextResponse.json({
    ok: true,
    agent: profileRes.data,
    selectedDate,
    availableDates,
    dayDistanceKm,
    dayShifts,
    points,
    projects: Array.from(projectMap.values()),
    surveys,
  });
}
