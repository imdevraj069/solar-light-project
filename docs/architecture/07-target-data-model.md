# 07 — Target Data Model

> **Prerequisite**: Reconcile against the live `supabase db pull` export (Phase 0) before authoring any incremental migration.

## 1. Core Domain Separation Rules
1. **Consignment vs. Trip (1 : N Transport Execution)**:
   - `consignments` represents the **goods, quantities, E-way bill, and dispatch clearance**.
   - `trips` represents a **physical transport execution** for a consignment (`consignment_id`, `driver_id`, `vehicle_number`, `tracking_token`, `status`: `assigned | active | completed | aborted | replaced`).
   - **Failure / Retry Support**: If a vehicle breaks down mid-route, the active trip transitions to `aborted` (preserving telemetry and checkpoints), and a replacement `trips` row can be created for the same `consignment_id` without overwriting the consignment or historical trip data. A partial unique index `UNIQUE (consignment_id) WHERE status IN ('assigned', 'active')` enforces at most one active trip per consignment.
2. **GPS Event vs. Delivery Receipt**:
   - `driver_checkpoints` and Realtime telemetry record **location evidence** (`crossed_at`, `latitude`, `longitude`, `accuracy_meters`).
   - `delivery_receipts` (submitted by the Vendor receiver) records **actual physical receipt**, item-wise `received_qty`, and triggers `discrepancies` on mismatch. GPS proximity **never** marks a consignment `received`.
3. **Separate Trader Loading vs. Vendor Installation Workflows (Multiple Sites, Poles & Stages)**:
   - Both share media upload infrastructure (`create-upload-session` / `finalize-upload`), **but remain distinct domain tables** with configurable stage-specific evidence requirements:
     - `loading_tasks` (belongs to `consignment_id` + Trader org): configurable requirements per consignment/item (item-wise `loaded_qty`, loading photos/videos, remarks, supervisor verification).
     - `installation_stage_templates` (configurable per project/system): defines ordered stages (e.g., Foundation, Pole Erection, Panel/Battery/Luminaire Mounting, Wiring, Commissioning) and per-stage evidence rules (`required_photos`, `require_video`, `require_gps_within_meters`, `require_remarks`, `require_supervisor_approval`).
     - `installation_tasks` (**1 `surveys` site $\rightarrow$ N `installation_tasks`**, supporting multiple poles/lights and multiple stages per site via `(survey_id, pole_sequence, stage_code)` — never assuming 1 survey = 1 installation task).
4. **Trader Vehicle/Driver Selection vs. Admin Dispatch Verification**:
   - **Trader Responsibility**: Before submitting a consignment (`submitted`), Trader selects the vehicle and driver (or requests driver onboarding), uploads the E-way bill, and completes loading verification.
   - **Admin Responsibility**: Admin inspects the submitted consignment, E-way bill, vehicle/driver assignment, and loading evidence, then approves (`cleared`), requests resubmission, or rejects.
4. **Organization Owner Self-Management**:
   - Trader Owners and Vendor Owners manage their own `organization_members` (invite, role assignment `owner | manager | staff`, deactivation) scoped strictly to their `organization_id`. Admin retains platform governance and override capability.
5. **Quantity & History Preservation**:
   - `consignment_items` stores `requested_qty`, `loaded_qty`, `verified_qty`, and `received_qty` as separate columns.
   - `survey_reviews`, `installation_evidence`, and `audit_logs` are append-only.

## 2. Invitation & Account Provisioning Lifecycle
1. **Provisioning**: Admin (for Org Owners/Agents/Drivers) or Org Owner (for Org Staff/Installers) invokes a transactional server workflow:
   - Create/invite Supabase Auth user (`auth.admin.createUser` or `inviteUserByEmail`) $\rightarrow$ `profiles` $\rightarrow$ `user_roles` $\rightarrow$ `organization_members` (or `project_agents` / `driver_tracking`).
   - **Atomic Rollback**: Any error in steps 2–4 immediately deletes the newly created Auth user (`auth.admin.deleteUser(userId)`).
2. **Password Setup / Reset**: Support Supabase Auth password reset/invite links so users set their own password on first login.
3. **Deactivation & Membership Change**:
   - Deactivating a member sets `organization_members.status = 'inactive'` (and `profiles.status = 'inactive'` + Auth ban if they have no other active org memberships), immediately revoking RLS access and middleware session validity.
   - Role changes update `organization_members.org_role` and `user_roles` with an `audit_logs` record.

## 3. Idempotency & Transactional Integrity
- Critical mutation tables (`consignments`, `trips`, `delivery_receipts`, `installation_evidence`, `survey_reviews`) include an optional `idempotency_key TEXT UNIQUE` (or composite `(actor_id, idempotency_key)`) to prevent duplicate submissions from offline Flutter retries or double-clicks.
