import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const pointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracy_m: z.number().finite().optional().nullable(),
  speed_mps: z.number().finite().optional().nullable(),
  battery_pct: z.number().int().min(0).max(100).optional().nullable(),
  is_charging: z.boolean().optional().nullable(),
  network_type: z.string().max(32).optional().nullable(),
  app_version: z.string().max(32).optional().nullable(),
  pending_queue_count: z.number().int().min(0).optional().nullable(),
  recorded_at: z.string().optional(),
});

const payloadSchema = z.object({
  shift_id: z.string().uuid(),
  points: z.array(pointSchema).min(1).max(200),
});

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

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
  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid payload" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { shift_id, points } = parsed.data;

  const { data: shift } = await admin
    .from("agent_shifts")
    .select("id, agent_id, total_distance_km")
    .eq("id", shift_id)
    .eq("agent_id", user.id)
    .maybeSingle();

  if (!shift) return NextResponse.json({ error: "Shift not found" }, { status: 404 });

  const { data: lastPt } = await admin
    .from("agent_location_points")
    .select("lat, lng, recorded_at")
    .eq("shift_id", shift_id)
    .order("recorded_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let addedKm = 0;
  let prevLat = lastPt ? Number(lastPt.lat) : null;
  let prevLng = lastPt ? Number(lastPt.lng) : null;

  const rows = points.map((p) => {
    const accurateEnough = p.accuracy_m == null || p.accuracy_m <= 50;
    if (accurateEnough && prevLat != null && prevLng != null) {
      const segKm = haversineKm(prevLat, prevLng, p.lat, p.lng);
      // Ignore tiny GPS jitter (< 5m) and impossible jumps (> 5km in one ping)
      if (segKm >= 0.005 && segKm <= 5) {
        addedKm += segKm;
      }
    }
    if (accurateEnough) {
      prevLat = p.lat;
      prevLng = p.lng;
    }
    return {
      shift_id,
      agent_id: user.id,
      lat: p.lat,
      lng: p.lng,
      accuracy_m: p.accuracy_m ?? null,
      speed_mps: p.speed_mps ?? null,
      battery_pct: p.battery_pct ?? null,
      is_charging: p.is_charging ?? null,
      network_type: p.network_type ?? null,
      app_version: p.app_version ?? null,
      pending_queue_count: p.pending_queue_count ?? 0,
      recorded_at: p.recorded_at || new Date().toISOString(),
    };
  });

  const { error: insErr } = await admin.from("agent_location_points").insert(rows);
  if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });

  const newTotalKm = Number((Number(shift.total_distance_km || 0) + addedKm).toFixed(3));
  await admin
    .from("agent_shifts")
    .update({ total_distance_km: newTotalKm, updated_at: new Date().toISOString() })
    .eq("id", shift_id);

  return NextResponse.json({ ok: true, inserted: rows.length, total_distance_km: newTotalKm });
}
