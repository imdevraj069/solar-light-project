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

  if (activeTrip?.id) {
    const { data: pts } = await admin
      .from('trip_location_points')
      .select('latitude, longitude, speed_mps, accuracy_meters, recorded_at')
      .eq('trip_id', activeTrip.id)
      .order('recorded_at', { ascending: false })
      .limit(1000);
    recentPoints = (pts ?? []).reverse();
  }

  const lastPoint = recentPoints.length > 0 ? recentPoints[recentPoints.length - 1] : null;

  return NextResponse.json({
    vehicleNumber: activeTrip?.vehicle_number ?? tracking.vehicle_number,
    tripId: activeTrip?.id ?? null,
    tripStatus: activeTrip?.status ?? null,
    checkpoints: checkpoints ?? [],
    recentPoints,
    lastSeenAt: lastPoint?.recorded_at ?? null,
  });
}
