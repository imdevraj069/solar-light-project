import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getLatestPosition } from '@/lib/tracking/redisPubSub';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token || token.length < 8) {
    return NextResponse.json({ error: 'Invalid tracking token' }, { status: 400 });
  }
  const { searchParams } = new URL(req.url);
  const isLiveMode = searchParams.get('mode') === 'live';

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

  const { data: activeTrip } = await admin
    .from('trips')
    .select('id, vehicle_number, status')
    .eq('driver_id', tracking.driver_id)
    .in('status', ['active', 'assigned', 'completed'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const cpQuery = admin
    .from('driver_checkpoints')
    .select('id, name, latitude, longitude, is_origin, is_destination, is_crossed, crossed_at, branch_group, is_skipped')
    .order('sequence_order', { ascending: true });

  const { data: checkpoints } = activeTrip?.id
    ? await cpQuery.eq('trip_id', activeTrip.id)
    : await cpQuery.eq('driver_id', tracking.driver_id).is('trip_id', null);

  // Fast path for 2s live polling: check Redis latest + single DB tail row (no 10k-row scan!)
  if (isLiveMode) {
    let latestPoint: {
      latitude: number;
      longitude: number;
      speed_mps: number | null;
      accuracy_meters: number | null;
      recorded_at: string;
      source: string;
    } | null = null;

    if (activeTrip?.id) {
      const [redisPt, { data: dbLast }] = await Promise.all([
        getLatestPosition('trip', activeTrip.id).catch(() => null),
        admin
          .from('trip_location_points')
          .select('latitude, longitude, speed_mps, accuracy_meters, recorded_at')
          .eq('trip_id', activeTrip.id)
          .order('recorded_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const dbTs = dbLast?.recorded_at ? new Date(dbLast.recorded_at).getTime() : 0;
      const redisTs = redisPt?.recordedAt ? new Date(redisPt.recordedAt).getTime() : 0;

      if (redisPt && typeof redisPt.latitude === 'number' && redisTs >= dbTs) {
        latestPoint = {
          latitude: redisPt.latitude,
          longitude: redisPt.longitude,
          speed_mps: redisPt.speedMps ?? null,
          accuracy_meters: redisPt.accuracyMeters ?? null,
          recorded_at: redisPt.recordedAt || new Date().toISOString(),
          source: 'Live (Redis)',
        };
      } else if (dbLast) {
        latestPoint = {
          latitude: dbLast.latitude,
          longitude: dbLast.longitude,
          speed_mps: dbLast.speed_mps ?? null,
          accuracy_meters: dbLast.accuracy_meters ?? null,
          recorded_at: dbLast.recorded_at,
          source: 'Server DB',
        };
      }
    }

    return NextResponse.json({
      vehicleNumber: activeTrip?.vehicle_number ?? tracking.vehicle_number,
      tripId: activeTrip?.id ?? null,
      tripStatus: activeTrip?.status ?? null,
      checkpoints: checkpoints ?? [],
      latestPoint,
      lastSeenAt: latestPoint?.recorded_at ?? null,
    });
  }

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
  let latestPoint: {
    latitude: number;
    longitude: number;
    speed_mps: number | null;
    accuracy_meters: number | null;
    recorded_at: string;
    source: string;
  } | null = lastPoint ? { ...lastPoint, source: 'Server DB' } : null;

  if (activeTrip?.id) {
    const redisPt = await getLatestPosition('trip', activeTrip.id).catch(() => null);
    const dbTs = lastPoint?.recorded_at ? new Date(lastPoint.recorded_at).getTime() : 0;
    const redisTs = redisPt?.recordedAt ? new Date(redisPt.recordedAt).getTime() : 0;
    if (redisPt && typeof redisPt.latitude === 'number' && redisTs >= dbTs) {
      latestPoint = {
        latitude: redisPt.latitude,
        longitude: redisPt.longitude,
        speed_mps: redisPt.speedMps ?? null,
        accuracy_meters: redisPt.accuracyMeters ?? null,
        recorded_at: redisPt.recordedAt || new Date().toISOString(),
        source: 'Live (Redis)',
      };
    }
  }

  return NextResponse.json({
    vehicleNumber: activeTrip?.vehicle_number ?? tracking.vehicle_number,
    tripId: activeTrip?.id ?? null,
    tripStatus: activeTrip?.status ?? null,
    checkpoints: checkpoints ?? [],
    recentPoints,
    sampledPath,
    totalStoredPoints,
    latestPoint,
    lastSeenAt: latestPoint?.recorded_at ?? null,
  });
}
