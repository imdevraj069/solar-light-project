import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function resolveUser(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) return user;
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const admin = createAdminClient();
  const { data } = await admin.auth.getUser(token);
  return data.user ?? null;
}

export async function GET(req: Request) {
  const user = await resolveUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("surveys")
    .select(
      "id, project_id, shift_id, village_name, pole_id, site_name, latitude, longitude, gps_accuracy, installation_type, recommended_wattage, shading_status, remarks, review_status, rejection_reason, admin_note, required_action, created_at, updated_at"
    )
    .eq("agent_id", user.id)
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const rows = data ?? [];
  return NextResponse.json({
    ok: true,
    counts: {
      total: rows.length,
      pending: rows.filter((r) => r.review_status === "pending").length,
      approved: rows.filter((r) => r.review_status === "approved").length,
      rejected: rows.filter((r) => r.review_status === "rejected").length,
    },
    surveys: rows,
  });
}
