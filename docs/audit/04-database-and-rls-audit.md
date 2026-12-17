# 04 — Database and RLS Audit

> **Important Note**: This audit compares the SQL migration files committed in the repositories against `SUPABASE_SCHEMA_HANDOFF.md` and application queries. Live production `pg_catalog` / `pg_policies` inspection was **not** executed in Pass 1/Pass 2. **No new migrations may be generated or applied until the live schema is exported and reconciled.**

## 1. Authoritative Schema Reconciliation Sequence (Mandatory Before Any Migration)
1. **Secure credentials**: Rotate `SUPABASE_SERVICE_ROLE_KEY` if `.env.local` was shared in ZIP archives.
2. **Export actual live schema**: Run `supabase db pull` (or `pg_dump --schema-only --schema=public`) against `iqpihrydgirnqhuxrdtm` in read-only mode.
3. **Compare with repository migrations**: Diff the live export against `001_initial_schema.sql` (6 tables) and `20261212000000_admin_portal_foundation.sql` (4 tables + 2 alters).
4. **Reconcile differences**: Capture all 15+ un-migrated tables, constraints, triggers (`trg_set_serial_pole_id`), RPCs (`is_super_admin`, `submit_survey_review`), and live RLS policies into a reproducible baseline migration.
5. **Verify live RLS policies**: Confirm every exposed table in `public` has `ROW LEVEL SECURITY` enabled and tenant-scoped policies verified by negative tests.
6. **Only then prepare incremental migrations** (preserving all existing `surveys`, `survey_media`, `projects`, `profiles`, and `driver_tracking` data).

## 2. Migration Source-of-Truth Discrepancy (`BLOCKED_BY_SCHEMA`)
- **Committed Repo Migrations (10 tables)**:
  - `solar_field_app/supabase/migrations/001_initial_schema.sql`: `projects`, `villages`, `profiles`, `surveys`, `survey_media`, `sync_events`.
  - `solar-light-project/supabase/migrations/20261212000000_admin_portal_foundation.sql`: `user_roles`, `project_agents`, `survey_reviews`, `audit_logs` (plus `projects.code`, `surveys.review_status`).
- **Documented Live Objects Missing from Repo Migrations (15 tables + RPCs/triggers)**:
  - Tables: `organizations`, `organization_members`, `project_participants`, `clusters`, `cluster_locations`, `supply_packages`, `consignments`, `consignment_items`, `delivery_receipts`, `driver_tracking`, `driver_checkpoints`, `driver_locations`, `installation_tasks`, `installation_evidence`, `qc_inspections`.
  - Functions/Triggers: `public.is_super_admin(uid uuid)`, `public.submit_survey_review(...)`, `trg_set_serial_pole_id`.

## 3. Role Model Consolidation Defect
- `profiles.role` (legacy single-role column read by Flutter `login_screen.dart` and `main.dart`) coexists with `user_roles` (multi-role table read by Admin `dal.ts`).
- **Migration Rule**: Backfill `user_roles` from `profiles.role` for all existing users before updating Flutter to read `user_roles`, ensuring zero disruption to active agents, drivers, and admins.

## 4. Schema Gaps Identified for Target Workflows
1. `products` and `supply_package_items` do not exist yet (currently in Management Hub `seedData.ts`).
2. `trips` (separating transport execution from `consignments` and `driver_tracking`) is missing; needed to support vehicle breakdown/replacement retries.
3. `loading_tasks` (Trader warehouse loading workflow) is missing.
4. `discrepancies` (normalized shortage/damage resolution) is missing.
5. `create-upload-session` Edge Function requires `surveyId` and must be generalized for `consignment`, `loading_task`, `receipt`, and `installation_task` media with ownership checks.
