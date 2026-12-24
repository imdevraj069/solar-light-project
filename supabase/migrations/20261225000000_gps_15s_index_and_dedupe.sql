-- Phase 1: Composite index for fast 15s GPS route playback & latest-point lookup
CREATE INDEX IF NOT EXISTS idx_trip_location_points_trip_time
  ON public.trip_location_points (trip_id, recorded_at DESC);
