# 09 — Dependency-Ordered Implementation Roadmap

> **First Vertical Slice Milestone**: Complete **Phases 0 $\rightarrow$ 1 $\rightarrow$ 2 $\rightarrow$ 3 $\rightarrow$ Phase 4 (Dispatch Approval)** end-to-end with real Supabase data (`Admin -> Trader onboarding -> Project assignment -> Supply package -> Consignment -> Loading evidence -> Admin dispatch approval`) before proceeding to Driver tracking, Vendor installation, and QC.

---

## Phase 0: Security and Database Truth (Execution Checklist)
- [ ] **P0-1: Credential Exposure Assessment & Rotation**
  - *Check*: Audit `.env.local`, `.env*`, and `git log` for committed secrets (without printing values). Rotate `SUPABASE_SERVICE_ROLE_KEY` in Supabase if exposed in ZIPs.
- [ ] **P0-2: Read-Only Live Schema & RLS Export**
  - *Check*: Run read-only `supabase db pull` / `pg_dump --schema-only` against `iqpihrydgirnqhuxrdtm` (no writes/migrations applied).
  - *DB Verification*: Diff live export against `001_initial_schema.sql` + `20261212000000_admin_portal_foundation.sql`; capture all 25 tables, triggers, RPCs, and RLS policies into a baseline migration.
- [ ] **P0-3: Repository Baseline Verification**
  - *Check*: Run `npx tsc --noEmit`, `pnpm run lint`, `npm run build` across web apps; verify `supabase/functions` and Flutter source state.
- [ ] **P0-4: Harden Provisioning Rollbacks** *(after Phase 0 findings approval)*
  - *Files*: `src/features/agents/actions.ts`, `src/features/drivers/actions.ts`
  - *Acceptance*: Simulated secondary table failure deletes Auth user; zero orphaned rows.

## Phase 1: Shared Identity and Organizations
- **P1-1: Consolidate Role Model (`profiles.role` $\rightarrow$ `user_roles`)**
  - *Deps*: P0-2 | *Files*: DB migration, `solar_field_app/lib/main.dart`, `login_screen.dart`, `src/lib/auth/dal.ts`
  - *Acceptance*: Existing users backfilled in `user_roles`; Flutter & Web route Agent/Driver/Installer/Trader/Vendor/Admin from `user_roles`.
- **P1-2: Management Hub Supabase Auth Middleware & `/vendor/*` Guard**
  - *Deps*: P1-1 | *Files*: `suryanexa-Solar-street-management-main/src/middleware.ts`
  - *Acceptance*: Unauthenticated requests to `/trader/*`, `/vendor/*`, `/management/*` redirect to login; cross-org access blocked.
- **P1-3: Org Owner Self-Service Member Provisioning & Lifecycle**
  - *Deps*: P1-1 | *Files*: Management Hub `/trader/team` & `/vendor/team` actions + RLS policies
  - *Acceptance*: Trader/Vendor Owners can invite, assign org roles, and deactivate members in **their own org only**; deactivated users lose access immediately.

## Phase 2: Project and Supply Relationships
- **P2-1: `products` & `supply_package_items` Schema + RLS**
  - *Deps*: P1-3 | *DB*: New migration + `UNIQUE (project_id, trader_org_id)` on `supply_packages`
  - *Acceptance*: Duplicate Trader-Vendor package on the same project is rejected by DB constraint; negative RLS blocks cross-org reads.
- **P2-2: Wire Product Catalog & Supply Package Views to Supabase**
  - *Deps*: P2-1 | *Files*: `productService.ts`, Admin `consignments/actions.ts`
  - *Acceptance*: Admin assigns Trader + Vendor to Prayagraj & creates supply package; Trader sees assigned project & required items from Supabase.

## Phase 3: Complete Trader Workflow (First Vertical Slice Core)
- **P3-1: `loading_tasks` Schema & Generalized Media Ownership**
  - *Deps*: P2-2 | *Files*: DB migration, `supabase/functions/create-upload-session/index.ts`, `finalize-upload/index.ts`
  - *Acceptance*: Edge function verifies task/consignment ownership before issuing upload URL; failed uploads never mark tasks complete.
- **P3-2: Wire Trader Consignments, Loading Tasks & Media to Supabase**
  - *Deps*: P3-1 | *Files*: `traderConsignmentService.ts`, `consignmentCore.ts`, `mediaService.ts`
  - *Acceptance*: Trader creates consignment with `consignment_items`, assigns `loading_tasks`, staff upload loading photo/video + `loaded_qty`, Trader uploads E-way bill/vehicle/driver and submits (`status = 'submitted'`). All persisted in Supabase (zero `localStorage` business writes).

## Phase 4: Dispatch and Logistics
- **P4-1: Transactional `approve_consignment_dispatch` RPC + `trips` Table**
  - *Deps*: P3-2 | *Files*: DB migration, Admin `consignments/actions.ts`, Management Hub `verificationService.ts`
  - *Acceptance*: **Completes First Vertical Slice.** Admin approves dispatch $\rightarrow$ `consignments.status = 'cleared'`, `trips` row (`assigned`) + `driver_checkpoints` + `audit_logs` created atomically. Supports `aborted` $\rightarrow$ replacement trip retry.
- **P4-2: Driver Tracking Integration & Delivery Receipts**
  - *Deps*: P4-1 | *Files*: `trackingService.ts`, `receiptService.ts`, `discrepancyService.ts`, Flutter `driver_tracking_service.dart`
  - *Acceptance*: Driver streams live location on `driver-stream:<token>`; Vendor submits `delivery_receipts` (`received_qty`); mismatches auto-create `discrepancies` without GPS auto-completing delivery.

## Phase 5: Vendor Workflow
- **P5-1: Vendor Portal Team, Site Allocation & Task Assignment**
  - *Deps*: P1-3, P2-1 | *Files*: Management Hub `/vendor/*`, Admin `installations/actions.ts`
  - *Acceptance*: Vendor Owner assigns approved Prayagraj sites & `installation_tasks` to specific Installers.
- **P5-2: Flutter Installer Upload Hardening, Offline Queue & Supervisor Review**
  - *Deps*: P5-1, P3-1 | *Files*: `installer_dashboard_screen.dart`, `local_db.dart`, Vendor/Admin review actions
  - *Acceptance*: Installer sees only `assigned_to == user.id` tasks; failed/offline upload queues locally and **never** transitions task to `submitted_for_review`; Supervisor/Admin can approve or request rework atomically.

## Phase 6: QC and Closure
- **P6-1: QC Inspections, Rework Loop & Handover Archive**
  - *Deps*: P5-2 | *Files*: `qcService.ts`, Admin `installations/actions.ts`
  - *Acceptance*: QC Inspector approves/rejects commissioned sites; handover records & full `audit_logs` trail preserved.

## Phase 7: Production Hardening
- **P7-1: Notifications, Reports, Offline Stress Testing & Negative RLS Suite**
  - *Deps*: P6-1
  - *Acceptance*: Full 30-step Prayagraj Pilot Acceptance Test and all negative RLS/security tests pass; existing Agent survey, shifting, and Driver flows verified regression-free.
