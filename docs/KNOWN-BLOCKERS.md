# Known Blockers & Deployment Requirements

1. **Apply Additive Migration (`20261215000000_ecosystem_complete_schema.sql`)**:
   - **Why**: Production migrations are not applied automatically without explicit approval (`PART 12`).
   - **Action**: Review and execute `supabase/migrations/20261215000000_ecosystem_complete_schema.sql` via Supabase Dashboard SQL Editor or `supabase db push`.
2. **Deploy Updated Google Drive Edge Functions**:
   - **Why**: `create-upload-session` and `finalize-upload` were generalized for `consignment`, `loading_task`, `eway_bill`, `delivery_receipt`, `installation_task`, and `qc_inspection`.
   - **Action**: Run `supabase functions deploy create-upload-session finalize-upload` against `iqpihrydgirnqhuxrdtm`.
3. **Redis URL for Multi-Instance Vercel WebSocket Fan-Out**:
   - **Why**: `REDIS_URL` is not yet configured in `.env.local` / Vercel; `redisPubSub.ts` falls back to single-instance `EventEmitter` until `REDIS_URL` is set.
   - **Action**: Provision a Redis instance (e.g., Upstash Redis) and set `REDIS_URL` in Vercel environment variables.
4. **Flutter Release APK & Physical Device Verification**:
   - **Why**: `flutter` CLI is not installed on this host.
   - **Action**: `rsync` `/home/dev/Documents/survey-app/solar_field_app/` to `devansh.local` and run `flutter analyze && flutter test && flutter build apk --release`, then verify 50s background tracking on a physical Android device.
