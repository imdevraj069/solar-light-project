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

  const rows = validPoints.map((p) => ({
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

  const { error } = await supabase.from('trip_location_points').insert(rows);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Broadcast ONLY the latest point on reconnect/batch sync (avoid flooding viewers)
  const latest = validPoints[validPoints.length - 1];
  await publishLocationEvent({
    type: 'latest_position',
    subjectType,
    subjectId,
    point: latest,
    serverTimestamp: new Date().toISOString(),
  });

  return NextResponse.json({ inserted: rows.length });
}
