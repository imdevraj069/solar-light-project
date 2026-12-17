# Shared Live Location Tracking Engine (`Solar Street Management` & `SuryaNexa Pro`)

## Architecture
- **Transport**: Native WebSockets via Next.js Route Handler (`/api/tracking/ws`, `SOCKET` + `GET`/`POST` fallback)
- **Cross-Instance Fan-Out**: Redis Pub/Sub (`src/lib/tracking/redisPubSub.ts`, `REDIS_URL`) with local `EventEmitter` fallback
- **Default GPS Interval**: **50 seconds** (`projects.tracking_interval_seconds`, `organizations.tracking_interval_seconds`, Flutter `AppConfig.defaultTrackingIntervalSeconds = 50`)
- **Live Path**: `Flutter GPS (50s) -> WebSocket -> Next.js Tracking Gateway -> Redis Pub/Sub -> Authorized WebSocket Subscribers`
- **Durable 30-Day History**: Batched writes to `public.trip_location_points` via `/api/tracking/history` (`POST` batch sync, `GET` route playback), with `cleanup_expired_trip_locations()` retention cleanup after 30 days.

## Reusability (`TrackingContext`)
Accepts generic `{ appId, organizationId, projectId, subjectType, subjectId, assignedUserId, status, policy }` (`src/lib/tracking/types.ts`). Currently `subjectType = 'trip'`.

## Flutter Client (`lib/services/driver_tracking_service.dart` & `lib/data/local/local_db.dart`)
- Buffers every 50s GPS fix into SQLite `pending_trip_points`.
- Sends live point over Native `WebSocket.connect(...)` with exponential backoff reconnection (2s–60s) and HTTP fallback.
- Batch-syncs buffered points to `/api/tracking/history` without flooding live viewers (server broadcasts only `latest_position`).
- Stops GPS collection and closes WebSocket when the Trip is `completed` or `aborted`.
