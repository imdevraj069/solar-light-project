import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const decisionSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["approved", "rejected"]),
  admin_note: z.string().trim().optional().nullable(),
});

async function requireAdminUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = createAdminClient();
  const { data: roles } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .eq("status", "active");
  return (roles ?? []).some((r) => r.role === "admin" || r.role === "super_admin") ? { user, admin } : null;
}

export async function GET() {
  const ctx = await requireAdminUser();
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { data, error } = await ctx.admin
    .from("survey_shift_requests")
    .select("*, surveys(pole_id, village_name), profiles(full_name, email), projects(name, code)")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, requests: data ?? [] });
}

export async function PATCH(req: Request) {
  const ctx = await requireAdminUser();
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid payload" }, { status: 400 });
  }

  const { data, error } = await ctx.admin
    .from("survey_shift_requests")
    .update({
      status: parsed.data.status,
      admin_note: parsed.data.admin_note ?? null,
      reviewed_by: ctx.user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (parsed.data.status === "approved" && data?.survey_id) {
    await ctx.admin
      .from("surveys")
      .update({
        suggested_latitude: data.new_lat,
        suggested_longitude: data.new_lng,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.survey_id);
  }
  return NextResponse.json({ ok: true, request: data });
}
