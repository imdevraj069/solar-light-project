# 08 — Workflow State Machines & Transactional RPCs

## 1. RPC Security & Idempotency Contract
Every state-transition RPC must:
- Be declared `SECURITY DEFINER SET search_path = pg_catalog, public`.
- Have `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated;`.
- Verify `auth.uid()` is active, holds the required role, belongs to the authorized `organization_id` / `project_participants`, and is assigned to the entity.
- Accept an `idempotency_key` where retries/offline sync can occur, returning the existing result if already processed.
- Execute status update + side-effect inserts + `audit_logs` insert in a **single PostgreSQL transaction**.

---

## 2. Consignment & Dispatch State Machine (Trader $\rightarrow$ Admin)
`draft` $\rightarrow$ `loading_in_progress` $\rightarrow$ `loading_verified` (Trader Supervisor/Owner) $\rightarrow$ `submitted` (Trader Owner) $\rightarrow$ `cleared` | `resubmission_requested` | `rejected` (Admin)
- **Dispatch Approval RPC (`approve_consignment_dispatch`)**:
  - **Preconditions**: Current status is `submitted`; `eway_bill_no` & vehicle/driver present; at least 1 `consignment_items` row; loading evidence attached.
  - **Transaction**: Updates `consignments.status = 'cleared'`, creates `trips` row (`status = 'assigned'`, generates `tracking_token`), creates `driver_checkpoints`, writes `audit_logs`.
- **Resubmission / Rejection**: Preserves previous consignment items & loading evidence; Trader edits and re-submits.

## 3. Trip Execution State Machine (Driver)
`assigned` $\rightarrow$ `active` (Driver within 1 km of origin checkpoint) $\rightarrow$ `completed` (Driver within 2 km of destination checkpoint + explicit trip-complete action) | `aborted` (Admin/Trader exception).
- **Replacement Trip**: Only an `aborted` trip allows creating a new `trips` row (`assigned`) for the same `consignment_id`.
- **Telemetry Rule**: `driver-stream:<token>` Realtime Broadcast and `driver_checkpoints.crossed_at` record GPS evidence only; they **never** transition `consignments.status` to `received`.

## 4. Delivery Receipt & Discrepancy State Machine (Vendor)
- `delivery_receipts`: `pending_verification` $\rightarrow$ `accepted` | `discrepancy_raised` (auto-triggered when `received_qty < loaded_qty` or damage reported).
- `consignments`: `in_transit` $\rightarrow$ `received` | `partially_received` | `disputed` (updated atomically by `submit_delivery_receipt` RPC).
- `discrepancies`: `open` $\rightarrow$ `acknowledged` (Trader) $\rightarrow$ `resolved` | `escalated` (Admin).

## 5. Trader Loading Task State Machine (Distinct from Installation)
`pending` $\rightarrow$ `in_progress` $\rightarrow$ `loaded` (Warehouse Staff records `loaded_qty` + photo/video) $\rightarrow$ `verified` | `recheck_required` (Trader Supervisor).

## 6. Vendor Installation Task State Machine (Distinct from Loading)
`not_started` $\rightarrow$ `in_progress` $\rightarrow$ `submitted_for_review` (Flutter Installer, **only after** stage-specific photo/video/GPS/remarks rules pass and `finalize-upload` returns a valid file ID) $\rightarrow$ `approved` | `rework_required` (Vendor Supervisor / Admin) $\rightarrow$ `qc_approved` (QC Inspector).

---

## 7. Explicit Audit & Recovery Matrix (Failure Scenarios)

| Scenario | Audit Record (`audit_logs`) | Recovery & System Behavior |
| :--- | :--- | :--- |
| **Failed Invitation / Provisioning** | `PROVISION_USER_FAILED` (actor, email, stage) | Atomic rollback deletes Auth user (`auth.admin.deleteUser`); zero orphaned `profiles`/`user_roles` rows; admin/owner can retry cleanly. |
| **Employee Deactivation** | `DEACTIVATE_ORG_MEMBER` (actor, target, org_id) | Sets `organization_members.status = 'inactive'` (and bans/revokes session if no other active orgs); RLS & middleware block access immediately; open tasks remain reassignable. |
| **Failed Media Upload** | `MEDIA_UPLOAD_FAILED` (optional client `sync_events`) | Flutter keeps item in `LocalDb` (`pending_upload`); `installation_tasks.status` / `loading_tasks.status` is **not** advanced; user sees retry prompt. |
| **Aborted Trip (Breakdown)** | `ABORT_TRIP` (actor, trip_id, reason) | Trip moves to `aborted` (preserving checkpoints/telemetry); public `/track/[token]` expires; Admin/Trader creates replacement `trips` row (`assigned`) for same `consignment_id`. |
| **Partial Delivery** | `SUBMIT_DELIVERY_RECEIPT` (receipt_id, mismatches) | `consignments.status = 'partially_received'`; `discrepancies` row opened per mismatched item; original `requested_qty`/`loaded_qty` preserved. |
| **Rework Requested** | `REVIEW_INSTALLATION_TASK` (`rework_required`, reason) | Task returns to `rework_required`; prior `installation_evidence` remains append-only; Installer submits new evidence version. |
| **Duplicate Submission** | `IDEMPOTENCY_REPLAY` (no duplicate mutation) | Matching `idempotency_key` returns existing committed record without inserting duplicate rows or overwriting completed states. |
