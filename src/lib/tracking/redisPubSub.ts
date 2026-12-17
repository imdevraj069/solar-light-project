import Redis from 'ioredis';
import { EventEmitter } from 'events';
import type { LocationPoint, TrackingBroadcastEvent } from './types';

const localBus = new EventEmitter();
localBus.setMaxListeners(200);
const localLatestCache = new Map<string, LocationPoint>();

let pubClient: Redis | null = null;
let subClient: Redis | null = null;

function getRedisClients(): { pub: Redis; sub: Redis } | null {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[Tracking] REDIS_URL is not configured; falling back to single-instance EventEmitter.');
    }
    return null;
  }
  if (!pubClient) {
    pubClient = new Redis(redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
  }
  if (!subClient) {
    subClient = new Redis(redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
  }
  return { pub: pubClient, sub: subClient };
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

  const clients = getRedisClients();
  if (clients) {
    try {
      if (event.point) {
        await clients.pub.set(
          `${ch}:latest`,
          JSON.stringify(event.point),
          'EX',
          60 * 60 * 24 // 24h ephemeral latest cache
        );
      }
      await clients.pub.publish(ch, JSON.stringify(event));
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
  const clients = getRedisClients();
  if (clients) {
    try {
      const raw = await clients.pub.get(`${ch}:latest`);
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
  const clients = getRedisClients();

  if (clients) {
    try {
      const listener = (channel: string, message: string) => {
        if (channel === ch) {
          try {
            onEvent(JSON.parse(message) as TrackingBroadcastEvent);
          } catch {
            // Ignore malformed message
          }
        }
      };
      await clients.sub.subscribe(ch);
      clients.sub.on('message', listener);
      return async () => {
        clients.sub.off('message', listener);
        await clients.sub.unsubscribe(ch).catch(() => {});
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
