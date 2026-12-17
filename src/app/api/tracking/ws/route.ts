import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  authorizeTrackingSubject,
  createBearerSupabaseClient,
} from '@/lib/tracking/auth';
import {
  getLatestPosition,
  publishLocationEvent,
  subscribeTrackingChannel,
} from '@/lib/tracking/redisPubSub';
import type { LocationPoint } from '@/lib/tracking/types';

export const dynamic = 'force-dynamic';

/**
 * HTTP GET fallback & latest-position recovery endpoint.
 * For native WebSocket connections on Vercel/Next.js, use the SOCKET export below
 * or upgrade via @vercel/functions experimental_upgradeWebSocket when enabled.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const subjectType = searchParams.get('subjectType') || 'trip';
  const subjectId = searchParams.get('subjectId');
  const mode = (searchParams.get('mode') === 'publish' ? 'publish' : 'subscribe') as
    | 'publish'
    | 'subscribe';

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

  const authz = await authorizeTrackingSubject(supabase, user.id, subjectType, subjectId, mode);
  if (!authz.authorized || !authz.context) {
    return NextResponse.json({ error: authz.reason || 'Forbidden' }, { status: 403 });
  }

  const latest = await getLatestPosition(subjectType, subjectId);

  return NextResponse.json({
    context: authz.context,
    latestPosition: latest,
    transport: 'websocket',
    defaultIntervalSeconds: authz.context.policy.intervalSeconds,
  });
}

/**
 * HTTP POST live-point ingress (for environments without WebSocket upgrade or quick fallback).
 * Publishes to Redis Pub/Sub without writing every live tick individually to Supabase.
 */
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
  const point = body?.point as LocationPoint | undefined;

  if (!subjectId || !point || typeof point.latitude !== 'number' || typeof point.longitude !== 'number') {
    return NextResponse.json({ error: 'Invalid subjectId or GPS point' }, { status: 400 });
  }

  const authz = await authorizeTrackingSubject(supabase, user.id, subjectType, subjectId, 'publish');
  if (!authz.authorized) {
    return NextResponse.json({ error: authz.reason || 'Forbidden' }, { status: 403 });
  }

  await publishLocationEvent({
    type: 'location_update',
    subjectType,
    subjectId,
    point: {
      latitude: point.latitude,
      longitude: point.longitude,
      accuracyMeters: point.accuracyMeters ?? null,
      speedMps: point.speedMps ?? null,
      heading: point.heading ?? null,
      recordedAt: point.recordedAt || new Date().toISOString(),
    },
    serverTimestamp: new Date().toISOString(),
  });

  return NextResponse.json({ ok: true });
}

/**
 * Native WebSocket handler for Vercel / Next.js WebSocket-enabled runtimes.
 */
export async function SOCKET(
  client: WebSocket,
  request: NextRequest
) {
  const { searchParams } = new URL(request.url);
  const subjectType = searchParams.get('subjectType') || 'trip';
  const subjectId = searchParams.get('subjectId');
  const mode = (searchParams.get('mode') === 'publish' ? 'publish' : 'subscribe') as
    | 'publish'
    | 'subscribe';
  const token =
    searchParams.get('token') ||
    (request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '');

  if (!subjectId) {
    client.close(4001, 'Missing subjectId');
    return;
  }

  const supabase = token ? createBearerSupabaseClient(token) : await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    client.close(4001, 'Unauthorized');
    return;
  }

  const authz = await authorizeTrackingSubject(supabase, user.id, subjectType, subjectId, mode);
  if (!authz.authorized) {
    client.close(4003, authz.reason || 'Forbidden');
    return;
  }

  // Send latest known position on connect/reconnect
  const latest = await getLatestPosition(subjectType, subjectId);
  if (latest && client.readyState === client.OPEN) {
    client.send(
      JSON.stringify({
        type: 'latest_position',
        subjectType,
        subjectId,
        point: latest,
        serverTimestamp: new Date().toISOString(),
      })
    );
  }

  let unsubscribe: (() => Promise<void>) | null = null;
  if (mode === 'subscribe') {
    unsubscribe = await subscribeTrackingChannel(subjectType, subjectId, (event) => {
      if (client.readyState === client.OPEN) {
        client.send(JSON.stringify(event));
      }
    });
  }

  client.addEventListener('message', async (ev) => {
    if (mode !== 'publish') return;
    try {
      const msg = JSON.parse(String(ev.data)) as { point?: LocationPoint; type?: string };
      if (msg.point && typeof msg.point.latitude === 'number' && typeof msg.point.longitude === 'number') {
        await publishLocationEvent({
          type: 'location_update',
          subjectType,
          subjectId,
          point: {
            latitude: msg.point.latitude,
            longitude: msg.point.longitude,
            accuracyMeters: msg.point.accuracyMeters ?? null,
            speedMps: msg.point.speedMps ?? null,
            heading: msg.point.heading ?? null,
            recordedAt: msg.point.recordedAt || new Date().toISOString(),
          },
          serverTimestamp: new Date().toISOString(),
        });
      }
    } catch {
      // Ignore malformed frames
    }
  });

  client.addEventListener('close', () => {
    if (unsubscribe) void unsubscribe();
  });
}
