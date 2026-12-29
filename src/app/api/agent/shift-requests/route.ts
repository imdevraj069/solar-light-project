import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const shiftReqSchema = z.object({
  survey_id: z.string().uuid(),
  project_id: z.string().uuid(),
  old_lat: z.number().finite().optional().nullable(),
  old_lng: z.number().finite().optional().nullable(),
  new_lat: z.number().finite().min(-90).max(90),
  new_lng: z.number().finite().min(-180).max(180),
  reason: z.string().trim().min(3),
  photo_drive_id: z.string().optional().nullable(),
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
  const parsed = shiftReqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid payload" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("survey_shift_requests")
    .insert({
      ...parsed.data,
      agent_id: user.id,
      status: "pending",
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, request: data });
}
