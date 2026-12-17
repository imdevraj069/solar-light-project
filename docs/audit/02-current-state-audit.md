# 02 — Current State Audit (Evidence-Based)

## A. Admin Panel (`/srv/external/solar-light-project`)

### Finding ADM-01: Non-atomic account provisioning in `createAgentAction` and `createDriverAction`
- **Severity**: High | **Status**: `PARTIALLY_IMPLEMENTED`
- **Files**: `src/features/agents/actions.ts` (`createAgentAction`), `src/features/drivers/actions.ts` (`createDriverAction`)
- **Evidence**: Both actions call `adminClient.auth.admin.createUser(...)`, then `profiles.upsert(...)` (with rollback on error), and then call `user_roles.upsert(...)` and `project_agents.upsert(...)` / `driver_tracking.upsert(...)` **without checking returned errors or rolling back**.
- **Impact**: Partial failures leave orphaned Auth/profile rows without roles or project/driver records.
- **Correction**: Check errors on every step and call `adminClient.auth.admin.deleteUser(userId)` on any failure (matching `addOrgMemberAction` in `src/features/partners/actions.ts`).

### Finding ADM-02: Consignment approval does not create a Trip or validate state transitions
- **Severity**: High | **Status**: `PARTIALLY_IMPLEMENTED`
- **File**: `src/features/consignments/actions.ts` (`updateConsignmentStatusAction`)
- **Evidence**: Directly updates `consignments.status` to `'cleared' | 'in_transit' | 'received' | 'disputed'` without validating the prior state, without creating a driver trip/checkpoints, and writes `audit_logs` in a separate non-transactional query.
- **Correction**: Move status transitions into transactional PostgreSQL RPCs that validate prior status, create trip/checkpoint records on dispatch approval, and insert `audit_logs` atomically.

### Finding ADM-03: Installation task creation lacks assignee, project/vendor scope, and review actions
- **Severity**: High | **Status**: `PARTIALLY_IMPLEMENTED`
- **File**: `src/features/installations/actions.ts` (`createInstallationTaskAction`, `submitQcInspectionAction`)
- **Evidence**: `createInstallationTaskAction` only accepts `{ survey_id, stage_name }` and hardcodes `status: 'in_progress'`. It has no `assigned_to`, no vendor organization check, and no action to review/approve/reject `installation_evidence` submitted by Flutter installers.
- **Correction**: Add `assigned_to` (scoped to project Vendor members) and add `reviewInstallationTaskAction` (approve / request_resubmission) with `installation_evidence` inspection.

### Finding ADM-04: Non-transactional `deleteSurveyAction`
- **Severity**: Medium | **Status**: `IMPLEMENTED_BUT_UNTESTED`
- **File**: `src/features/surveys/actions.ts` (`deleteSurveyAction`)
- **Evidence**: Performs 4 sequential `delete()` calls (`cluster_locations`, `survey_reviews`, `survey_media`, `surveys`) followed by `audit_logs.insert` without a DB transaction.

---

## B. Management Hub (`/home/dev/Documents/survey-app/suryanexa-Solar-street-management-main`)

### Finding HUB-01: Operational services are 100% `localStorage` / `seedData` backed
- **Severity**: Critical | **Status**: `MOCK_ONLY`
- **Files**: All files in `src/services/management/` (except `staffAuthService.ts` login), `src/services/trader/productService.ts`, `src/services/trader/traderConsignmentService.ts`, `src/services/shared/consignmentCore.ts`, `src/services/shared/localStore.ts`
- **Evidence**: Every operational service imports `localStore.ts` (`window.localStorage`) and `seedData.ts`. No consignment, product, verification, tracking, receipt, discrepancy, installation, or QC data is read from or written to Supabase.
- **Impact**: Trader and Management Hub operations are browser-local prototypes; Admin Panel and Flutter cannot see any Management Hub data.

### Finding HUB-02: Media uploads stored in browser-local / IndexedDB
- **Severity**: Critical | **Status**: `MOCK_ONLY`
- **File**: `src/services/shared/mediaService.ts`
- **Evidence**: Uses `localStore` (`isBrowser`, `simulateLatency`) instead of Google Drive Edge Functions or Supabase Storage.

### Finding HUB-03: `middleware.ts` enforces legacy cookies, not Supabase Auth, and omits `/vendor`
- **Severity**: High | **Status**: `PARTIALLY_IMPLEMENTED`
- **File**: `src/middleware.ts`
- **Evidence**: `hasValidTraderCookie` and `hasValidMgmtCookie` check `SESSION_COOKIE_NAMES.TRADER` and `SESSION_COOKIE_NAMES.MANAGEMENT`. `/vendor` is not included in `config.matcher`.

---

## C. Flutter Field App (`/home/dev/Documents/survey-app/solar_field_app`)

### Finding FLT-01: Installer submission silently succeeds when Drive upload fails
- **Severity**: Critical | **Status**: `PARTIALLY_IMPLEMENTED`
- **File**: `lib/features/installer/installer_dashboard_screen.dart` (`_submitWithEvidence`)
- **Evidence**: `uploadUrl = sessionRes.data?['uploadUrl'] as String?;` — if `uploadUrl == null`, it skips the `Dio().put(...)` upload, inserts `installation_evidence` with `drive_file_id: null`, and updates `installation_tasks.status = 'submitted_for_review'`.
- **Impact**: Tasks can be marked submitted with zero uploaded evidence. Also does not call `finalize-upload`, has no offline queue (`LocalDb`), and allows empty remarks.

### Finding FLT-02: Role routing reads legacy `profiles.role` instead of `user_roles`
- **Severity**: Medium | **Status**: `PARTIALLY_IMPLEMENTED`
- **Files**: `lib/features/auth/login_screen.dart` (lines 35-38), `lib/main.dart` (lines 45-48)
- **Evidence**: Queries `profiles.select('role')` instead of querying `user_roles` (with fallback).

### Finding FLT-03: `driver_tracking_service.dart` proximity auto-crossing
- **Severity**: Medium | **Status**: `IMPLEMENTED_BUT_UNTESTED`
- **File**: `lib/services/driver_tracking_service.dart`
- **Evidence**: Broadcasts to `driver-stream:<token>` and marks `driver_checkpoints.is_crossed = true` when within 2 km. Lacks server-side verification and separate delivery confirmation.

---

## D. Build & Static Analysis Results

| Repository | Command | Result |
| :--- | :--- | :--- |
| Admin Panel | `cd /srv/external/solar-light-project && npx tsc --noEmit && pnpm run lint` | **PASS** (exit code `0`) |
| Management Hub | `cd /home/dev/Documents/survey-app/suryanexa-Solar-street-management-main && npm run typecheck` | **FAIL in current shell** (`tsc: command not found`; `npm run build` previously passed 36/36 routes) |
| Flutter Field App | `flutter analyze` | **NOT_VERIFIABLE** on this host (`flutter` CLI not installed; builds run on `devansh.local`) |
