# Changelog — Master Implementation Mandate

## 2026-12-16
- **Database & Security (`20261215000000_ecosystem_complete_schema.sql`)**:
  - Added RLS policies for `discrepancies`, `installation_stage_templates`, `trip_location_points`, and scoped `loading_tasks` policies by `org_role` and `assigned_to`.
  - Added `trip_location_points` (30-day retention + `cleanup_expired_trip_locations()`), configurable `tracking_interval_seconds` (default 50s), and hardened `SECURITY DEFINER` RPCs: `start_trip`, `complete_trip`, `abort_trip_and_replace`, `approve_consignment_dispatch`, `submit_delivery_receipt`, `review_installation_task`.
- **Shared Live Tracking Engine (Replaced GetStream & Supabase Realtime)**:
  - Removed `/api/stream-token`.
  - Added `src/lib/tracking/{types,redisPubSub,auth}.ts`, `/api/tracking/ws`, and `/api/tracking/history` in Admin Panel (`ioredis` installed).
  - Replaced Flutter `driver_tracking_service.dart` (20s Supabase Realtime) with 50s Native WebSocket + `LocalDb.pending_trip_points` offline buffer + batch sync.
- **Management Hub**:
  - Installed `node_modules` (`npm install`).
  - Upgraded `src/middleware.ts` to Supabase Auth JWT validation covering `/trader/*`, `/vendor/*`, `/management/*`.
  - Wired `mediaService.ts` (Google Drive), `productService.ts`, `traderConsignmentService.ts`, `verificationService.ts`, `receiptService.ts`, and `vendor/dashboard/page.tsx` to Supabase via `src/lib/supabase/syncBridge.ts`.
- **Admin Panel**:
  - Hardened Auth rollbacks in `createAgentAction` and `createDriverAction`.
  - Added `approveConsignmentDispatchAction`, `abortTripAndReplaceAction`, `reviewInstallationTaskAction`.
