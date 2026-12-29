import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const shiftActionSchema = z.object({
  action: z.enum(["start", "pause", "resume", "end"]),
  project_id: z.string().uuid().optional(),
  shift_id: z.string().uuid().optional(),
  lat: z.number().finite().optional().nullable(),
  lng: z.number().finite().optional().nullable(),
});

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

export async function POST(req: Request) {
  const user = await resolveUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = shiftActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid payload" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { action, project_id, shift_id, lat, lng } = parsed.data;
  const now = new Date().toISOString();

  if (action === "start") {
    if (!project_id) return NextResponse.json({ error: "project_id is required to start shift" }, { status: 400 });
    const { data, error } = await admin
      .from("agent_shifts")
      .insert({
        agent_id: user.id,
        project_id,
        status: "active",
        started_at: now,
        start_lat: lat ?? null,
        start_lng: lng ?? null,
        updated_at: now,
      })
      .select("*")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, shift: data });
  }

  if (!shift_id) return NextResponse.json({ error: "shift_id is required" }, { status: 400 });
  const patch: Record<string, unknown> = { updated_at: now };
  if (action === "pause") patch.status = "paused";
  if (action === "resume") patch.status = "active";
  if (action === "end") {
    patch.status = "ended";
    patch.ended_at = now;
    patch.end_lat = lat ?? null;
    patch.end_lng = lng ?? null;
  }

  const { data, error } = await admin
    .from("agent_shifts")
    .update(patch)
    .eq("id", shift_id)
    .eq("agent_id", user.id)
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, shift: data });
}
