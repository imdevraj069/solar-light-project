import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  authorizeTrackingSubject,
  createBearerSupabaseClient,
} from '@/lib/tracking/auth';
import { publishLocationEvent } from '@/lib/tracking/redisPubSub';
import type { LocationPoint } from '@/lib/tracking/types';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const subjectType = searchParams.get('subjectType') || 'trip';
  const subjectId = searchParams.get('subjectId');

  if (!subjectId) {
    return NextResponse.json({ error: 'subjectId is required' }, { status: 400 });
  }

  const authHeader = request.headers.get('authorization');
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const supabase = bearer ? createBearerSupabaseClient(bearer) : await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const authz = await authorizeTrackingSubject(supabase, user.id, subjectType, subjectId, 'subscribe');
  if (!authz.authorized) {
    return NextResponse.json({ error: authz.reason || 'Forbidden' }, { status: 403 });
  }

  const { data: points, error } = await supabase
    .from('trip_location_points')
    .select('latitude, longitude, accuracy_meters, speed_mps, heading, recorded_at')
    .eq('subject_type', subjectType)
    .eq('subject_id', subjectId)
    .order('recorded_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    subjectType,
    subjectId,
    points: points ?? [],
  });
}

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const supabase = bearer ? createBearerSupabaseClient(bearer) : await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const subjectType = (body?.subjectType as string) || 'trip';
  const subjectId = body?.subjectId as string | undefined;
  const points = (body?.points as LocationPoint[]) || [];

  if (!subjectId || !Array.isArray(points) || points.length === 0) {
    return NextResponse.json({ error: 'subjectId and non-empty points array required' }, { status: 400 });
  }

  const authz = await authorizeTrackingSubject(supabase, user.id, subjectType, subjectId, 'publish');
  if (!authz.authorized) {
    return NextResponse.json({ error: authz.reason || 'Forbidden' }, { status: 403 });
  }

  const validPoints = points.filter(
    (p) => typeof p.latitude === 'number' && typeof p.longitude === 'number' && Boolean(p.recordedAt)
  );

  if (validPoints.length === 0) {
    return NextResponse.json({ error: 'No valid GPS points provided' }, { status: 400 });
  }

  // Stationary deduplication: skip redundant DB rows (< 5m and < 60s from previous saved point)
  const haversineMeters = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(a));
  };

  const { data: lastSaved } = await supabase
    .from('trip_location_points')
    .select('latitude, longitude, recorded_at')
    .eq('subject_type', subjectType)
    .eq('subject_id', subjectId)
    .order('recorded_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let prevLat = lastSaved ? Number(lastSaved.latitude) : null;
  let prevLng = lastSaved ? Number(lastSaved.longitude) : null;
  let prevTs = lastSaved ? new Date(String(lastSaved.recorded_at)).getTime() : null;

  // Stationary deduplication: skip redundant DB rows within 100m, EXCEPT save a heartbeat every 5 min (300s)
  const dedupedPoints = validPoints.filter((p) => {
    const ts = new Date(p.recordedAt).getTime();
    if (prevLat !== null && prevLng !== null && prevTs !== null && Number.isFinite(ts)) {
      const dist = haversineMeters(prevLat, prevLng, p.latitude, p.longitude);
      const elapsedSec = Math.abs(ts - prevTs) / 1000;
      if (dist <= 100 && elapsedSec < 300) {
        return false;
      }
    }
    prevLat = p.latitude;
    prevLng = p.longitude;
    prevTs = Number.isFinite(ts) ? ts : prevTs;
    return true;
  });

  const rows = dedupedPoints.map((p) => ({
    app_id: 'solar_street_management',
    subject_type: subjectType,
    subject_id: subjectId,
    trip_id: subjectType === 'trip' ? subjectId : null,
    driver_id: user.id,
    latitude: p.latitude,
    longitude: p.longitude,
    accuracy_meters: p.accuracyMeters ?? null,
    speed_mps: p.speedMps ?? null,
    heading: p.heading ?? null,
    recorded_at: p.recordedAt,
  }));

  if (rows.length > 0) {
    const { error } = await supabase.from('trip_location_points').insert(rows);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  // Always broadcast the latest live position to viewers (even when stationary dedupe skipped DB insert)
  const latest = validPoints[validPoints.length - 1];
  await publishLocationEvent({
    type: 'latest_position',
    subjectType,
    subjectId,
    point: latest,
    serverTimestamp: new Date().toISOString(),
  });

  // Dynamic checkpoint crossing & 5 km first-branch auto-detection (Route A vs Route B)
  if (subjectType === 'trip' && latest) {
    try {
      const { data: cps } = await supabase
        .from('driver_checkpoints')
        .select('id, latitude, longitude, sequence_order, branch_group, is_origin, is_destination, is_crossed, is_skipped')
        .eq('trip_id', subjectId)
        .eq('is_skipped', false)
        .order('sequence_order', { ascending: true });

      const list = (cps ?? []) as Array<{
        id: string;
        latitude: number;
        longitude: number;
        sequence_order: number;
        branch_group: string | null;
        is_origin: boolean;
        is_destination: boolean;
        is_crossed: boolean;
        is_skipped: boolean;
      }>;

      const decidedBranch = list.find((c) => c.branch_group && c.is_crossed)?.branch_group ?? null;
      const nowIso = new Date().toISOString();

      // If no branch decided yet, test first checkpoint of each branch with 5 km decision radius
      if (!decidedBranch) {
        const branchGroups = Array.from(new Set(list.map((c) => c.branch_group).filter(Boolean))) as string[];
        for (const bg of branchGroups) {
          const first = list.find((c) => c.branch_group === bg);
          if (!first) continue;
          const d = haversineMeters(latest.latitude, latest.longitude, first.latitude, first.longitude);
          if (d <= 5000) {
            await supabase
              .from('driver_checkpoints')
              .update({ is_crossed: true, crossed_at: nowIso })
              .eq('id', first.id);
            await supabase
              .from('driver_checkpoints')
              .update({ is_skipped: true })
              .eq('trip_id', subjectId)
              .not('branch_group', 'is', null)
              .neq('branch_group', bg);
            break;
          }
        }
      }

      // Geofence rules:
      // - Origin (is_origin): 1 km lock via start_trip RPC only (skip 15 km auto-cross)
      // - Destination (is_destination): 2 km lock via complete_trip RPC only (skip 15 km auto-cross)
      // - Intermediate checkpoints: 15 km auto-cross (covers highway bypasses)
      for (const cp of list) {
        if (cp.is_crossed || cp.is_skipped || cp.is_origin || cp.is_destination) continue;
        if (cp.branch_group && decidedBranch && cp.branch_group !== decidedBranch) continue;
        if (cp.branch_group && !decidedBranch) continue;
        const d = haversineMeters(latest.latitude, latest.longitude, cp.latitude, cp.longitude);
        if (d <= 15000) {
          await supabase
            .from('driver_checkpoints')
            .update({ is_crossed: true, crossed_at: nowIso })
            .eq('id', cp.id);
        }
      }
    } catch {
      // non-fatal: never block live tracking response
    }
  }

  return NextResponse.json({ inserted: rows.length, skippedStationary: validPoints.length - rows.length });
}
