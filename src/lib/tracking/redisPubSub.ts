import Redis from 'ioredis';
import { EventEmitter } from 'events';
import type { LocationPoint, TrackingBroadcastEvent } from './types';

const localBus = new EventEmitter();
localBus.setMaxListeners(200);
const localLatestCache = new Map<string, LocationPoint>();

let pubClient: Redis | null = null;
let subClient: Redis | null = null;

function createRedisClient(redisUrl: string, role: 'pub' | 'sub'): Redis {
  const isTls = redisUrl.startsWith('rediss://');
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 4000,
    keepAlive: 10000,
    enableReadyCheck: false,
    lazyConnect: true,
    tls: isTls ? {} : undefined,
    retryStrategy: (times) => Math.min(times * 250, 2000),
  });
  // Prevent Node/Vercel "[ioredis] Unhandled error event: Error: read ECONNRESET" floods
  client.on('error', (err) => {
    const msg = err?.message || String(err);
    if (!msg.includes('ECONNRESET')) {
      console.warn(`[Tracking][redis-${role}] ${msg}`);
    }
  });
  return client;
}

function getPubClient(): Redis | null {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return null;
  if (!pubClient || pubClient.status === 'end') {
    pubClient = createRedisClient(redisUrl, 'pub');
  }
  return pubClient;
}

function getSubClient(): Redis | null {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return null;
  if (!subClient || subClient.status === 'end') {
    subClient = createRedisClient(redisUrl, 'sub');
  }
  return subClient;
}

export function channelName(subjectType: string, subjectId: string): string {
  return `tracking:${subjectType}:${subjectId}`;
}

export async function publishLocationEvent(
  event: TrackingBroadcastEvent
): Promise<void> {
  const ch = channelName(event.subjectType, event.subjectId);
  if (event.point) {
    localLatestCache.set(ch, event.point);
  }

  const pub = getPubClient();
  if (pub) {
    try {
      if (pub.status === 'wait') await pub.connect();
      if (event.point) {
        await pub.set(
          `${ch}:latest`,
          JSON.stringify(event.point),
          'EX',
          60 * 60 * 24 // 24h ephemeral latest cache
        );
      }
      await pub.publish(ch, JSON.stringify(event));
      return;
    } catch {
      // Fallback to local emitter if Redis temporarily unreachable
    }
  }

  localBus.emit(ch, event);
}

export async function getLatestPosition(
  subjectType: string,
  subjectId: string
): Promise<LocationPoint | null> {
  const ch = channelName(subjectType, subjectId);
  const pub = getPubClient();
  if (pub) {
    try {
      if (pub.status === 'wait') await pub.connect();
      const raw = await pub.get(`${ch}:latest`);
      if (raw) return JSON.parse(raw) as LocationPoint;
    } catch {
      // Fallback to local cache
    }
  }
  return localLatestCache.get(ch) ?? null;
}

export async function subscribeTrackingChannel(
  subjectType: string,
  subjectId: string,
  onEvent: (event: TrackingBroadcastEvent) => void
): Promise<() => Promise<void>> {
  const ch = channelName(subjectType, subjectId);
  const sub = getSubClient();

  if (sub) {
    try {
      if (sub.status === 'wait') await sub.connect();
      const listener = (channel: string, message: string) => {
        if (channel === ch) {
          try {
            onEvent(JSON.parse(message) as TrackingBroadcastEvent);
          } catch {
            // Ignore malformed message
          }
        }
      };
      await sub.subscribe(ch);
      sub.on('message', listener);
      return async () => {
        sub.off('message', listener);
        await sub.unsubscribe(ch).catch(() => {});
      };
    } catch {
      // Fallback to local emitter
    }
  }

  localBus.on(ch, onEvent);
  return async () => {
    localBus.off(ch, onEvent);
  };
}
