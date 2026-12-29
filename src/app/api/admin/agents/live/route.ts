import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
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

  const { data: shifts, error } = await admin
    .from("agent_shifts")
    .select("id, agent_id, project_id, status, started_at, ended_at, start_lat, start_lng, end_lat, end_lng, total_distance_km, surveys_count, profiles(full_name, email, phone), projects(name, code)")
    .order("started_at", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, shifts: shifts ?? [] });
}
