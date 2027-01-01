import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const reviewSchema = z.object({
  review_status: z.enum(["approved", "rejected", "pending"]),
  rejection_reason: z.string().trim().optional().nullable(),
  admin_note: z.string().trim().optional().nullable(),
  required_action: z.string().trim().optional().nullable(),
});

export async function POST(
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

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid payload" }, { status: 400 });
  }

  const { data, error } = await admin
    .from("surveys")
    .update({
      review_status: parsed.data.review_status,
      rejection_reason: parsed.data.review_status === "rejected" ? (parsed.data.rejection_reason ?? null) : null,
      admin_note: parsed.data.admin_note ?? null,
      required_action: parsed.data.review_status === "rejected" ? (parsed.data.required_action ?? null) : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("id, review_status, rejection_reason, admin_note, required_action")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, survey: data });
}
