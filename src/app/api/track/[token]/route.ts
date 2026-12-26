import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token || token.length < 8) {
    return NextResponse.json({ error: 'Invalid tracking token' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: tracking, error: trackErr } = await admin
    .from('driver_tracking')
    .select('driver_id, vehicle_number, is_active')
    .eq('tracking_token', token)
    .maybeSingle();

  if (trackErr) {
    return NextResponse.json({ error: 'Tracking lookup failed' }, { status: 500 });
  }
  if (!tracking || !tracking.is_active) {
    return NextResponse.json({ error: 'Tracking link not found or inactive' }, { status: 404 });
  }

  const [{ data: activeTrip }, { data: checkpoints }] = await Promise.all([
    admin
      .from('trips')
      .select('id, vehicle_number, status')
      .eq('driver_id', tracking.driver_id)
      .in('status', ['active', 'assigned', 'completed'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('driver_checkpoints')
      .select('id, name, latitude, longitude, is_origin, is_destination, is_crossed, crossed_at, branch_group, is_skipped')
      .eq('driver_id', tracking.driver_id)
      .order('sequence_order', { ascending: true }),
  ]);

  let recentPoints: Array<{
    latitude: number;
    longitude: number;
    speed_mps: number | null;
    accuracy_meters: number | null;
    recorded_at: string;
  }> = [];
  let sampledPath: Array<[number, number]> = [];
  let totalStoredPoints = 0;

  if (activeTrip?.id) {
    // Paginate through all trip points chronologically (up to 10,000) so long trips never lose Origin
    const allPts: typeof recentPoints = [];
    const PAGE = 1000;
    for (let offset = 0; offset < 10000; offset += PAGE) {
      const { data: batch } = await admin
        .from('trip_location_points')
        .select('latitude, longitude, speed_mps, accuracy_meters, recorded_at')
        .eq('trip_id', activeTrip.id)
        .order('recorded_at', { ascending: true })
        .range(offset, offset + PAGE - 1);
      if (!batch || batch.length === 0) break;
      allPts.push(...batch);
      if (batch.length < PAGE) break;
    }

    totalStoredPoints = allPts.length;
    recentPoints = allPts.slice(-1000);

    // Build adaptive sampled path (Origin -> evenly spaced ~25 waypoints -> Current) for OSRM road-snapping
    const originCp = (checkpoints ?? []).find((c) => c.is_origin);
    if (originCp) {
      sampledPath.push([originCp.latitude, originCp.longitude]);
    }
    if (allPts.length > 0) {
      const step = Math.max(1, Math.ceil(allPts.length / 25));
      for (let i = 0; i < allPts.length; i += step) {
        sampledPath.push([allPts[i].latitude, allPts[i].longitude]);
      }
      const last = allPts[allPts.length - 1];
      const prev = sampledPath[sampledPath.length - 1];
      if (!prev || prev[0] !== last.latitude || prev[1] !== last.longitude) {
        sampledPath.push([last.latitude, last.longitude]);
      }
    }
    // Deduplicate identical consecutive coordinates
    sampledPath = sampledPath.filter(
      (pt, idx, arr) => idx === 0 || pt[0] !== arr[idx - 1][0] || pt[1] !== arr[idx - 1][1]
    );
  }

  const lastPoint = recentPoints.length > 0 ? recentPoints[recentPoints.length - 1] : null;

  return NextResponse.json({
    vehicleNumber: activeTrip?.vehicle_number ?? tracking.vehicle_number,
    tripId: activeTrip?.id ?? null,
    tripStatus: activeTrip?.status ?? null,
    checkpoints: checkpoints ?? [],
    recentPoints,
    sampledPath,
    totalStoredPoints,
    lastSeenAt: lastPoint?.recorded_at ?? null,
  });
}
