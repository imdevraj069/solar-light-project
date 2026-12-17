# 11 — Open Decisions Requiring Confirmation

1. **Unloading OTP**: Confirm whether OTP handshake during Vendor unloading is optional or mandatory for the Prayagraj pilot (previously noted as optional).
2. **Drive vs. Supabase Storage for Sensitive Docs**: Field photos/videos use Google Drive Edge Functions. Confirm whether E-way bills, driver licenses, and commercial agreements should remain on Drive or move to private Supabase Storage buckets with signed URLs.
3. **Vendor Portal Scope**: Confirm whether Vendor staff/supervisors will use `/vendor/*` inside the Management Hub exclusively, or also need a Vendor Supervisor role inside the Flutter app.
4. **Checkout / Checkpoint Interval**: Confirm whether `driver_checkpoints` are route waypoints (~100–150 km) and whether 2 km geofence auto-crossing is sufficient or requires manual driver confirmation.
5. **Service Role Key Rotation**: Confirm whether `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` was included in `solar-light-plan(2).zip` and needs immediate rotation.
