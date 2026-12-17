# 05 — Security Audit & Authorization Matrix

## 1. Critical & High Security Findings

### SEC-01: Privileged `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (`BLOCKED_BY_SECURITY`)
- **Location**: `/srv/external/solar-light-project/.env.local` (key presence verified; value never printed).
- **Action**: Rotate key in Supabase Dashboard, update Vercel/server env vars, and exclude `.env.local` from all ZIPs and Git commits.

### SEC-02: Management Hub `middleware.ts` trusts legacy client cookies (`PARTIALLY_IMPLEMENTED`)
- **Location**: `/home/dev/Documents/survey-app/suryanexa-Solar-street-management-main/src/middleware.ts`
- **Action**: Replace cookie-regex checks with `@supabase/ssr` `supabase.auth.getUser()` and include `/vendor/:path*` in `config.matcher`.

### SEC-03: `SECURITY DEFINER` RPC Hardening Standard (Mandatory for All New & Existing RPCs)
Every `SECURITY DEFINER` PostgreSQL function **must** enforce:
1. `SET search_path = pg_catalog, public` on the function definition to prevent search-path hijacking.
2. `REVOKE ALL ON FUNCTION ... FROM PUBLIC;` followed by `GRANT EXECUTE ON FUNCTION ... TO authenticated;` (never grant to `anon`).
3. Explicit authenticated actor check: `IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;`.
4. Explicit role + organization membership + project/package scope check inside the function body (never trust client-supplied `actor_id` or `org_id`).

### SEC-04: Edge Function `create-upload-session` & `finalize-upload` Authorization
- Validate `auth.uid()` ownership/assignment to the target `survey_id`, `consignment_id`, `loading_task_id`, or `installation_task_id` before issuing Drive upload URLs.
- Restrict sensitive commercial documents (E-way bills, driver licenses) to private Supabase Storage buckets with short-lived signed URLs rather than `anyone:reader` Drive permissions.

---

## 2. Global Roles vs. Organization-Specific Roles & Authorization Matrix
**Critical Distinction**:
- **Global Roles (`user_roles.role`)**: Platform identity classification (`super_admin`, `admin`, `trader`, `vendor`, `agent`, `driver`, `installer`, `qc_inspector`). A global role **never** grants cross-tenant access on its own.
- **Organization-Specific Roles (`organization_members.org_role`)**: Scoped authority inside a specific `organization_id` (`owner`, `manager`, `staff`).
- **Effective Permission Formula**: `Active Global Role + Active Organization Membership (status = 'active') + Active Project Participation / Supply Package / Task Assignment`.

### Secure Tracking Visibility Matrix
| Viewer | Access Mechanism | Visible Data | Restrictions |
| :--- | :--- | :--- | :--- |
| **Admin / Super Admin** | Authenticated Supabase session | All active/historical trips, driver details, checkpoints, consignments | Full governance |
| **Assigned Trader** | Authenticated + `supply_packages.trader_org_id` match | Live stream, checkpoints, vehicle/driver for **own** supply package's trip | Cannot see other Traders' trips |
| **Assigned Vendor** | Authenticated + `supply_packages.vendor_org_id` match | Live stream, checkpoints, ETA for **own** supply package's arriving trip | Cannot see other Vendors' trips |
| **Assigned Driver** | Authenticated + `trips.driver_id = auth.uid()` | Own assigned trip, origin/destination/checkpoints, telemetry publish | Cannot see other drivers' trips |
| **Public Link (`/track/[token]`)** | Unauthenticated high-entropy `tracking_token` | Live lat/lng, vehicle number, checkpoint progress | **No driver PII/phone/license**; auto-expires when trip is `completed` or `aborted` |

### Role & Permission Matrix

| Capability | Super Admin | Admin | Trader Owner | Trader Manager/Staff | Vendor Owner | Vendor Manager/Staff | Driver | Installer | Agent |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Create/Edit Projects & Orgs | Yes | Yes | No | No | No | No | No | No | No |
| Create Supply Packages | Yes | Yes | No | No | No | No | No | No | No |
| Manage Own Org Members | Yes | Oversight | **Own Org** | No | **Own Org** | No | No | No | No |
| Manage Products & Consignments | Oversight | Oversight | **Own Org** | Assigned | No | No | No | No | No |
| Assign & Execute Loading Tasks | Oversight | Oversight | **Own Org** | Assigned | No | No | No | No | No |
| Approve/Reject Dispatch | Yes | Yes | No | No | No | No | No | No | No |
| Assign Driver & View Trip | Yes | Yes | Own Pkg | Own Pkg | Own Pkg | Own Pkg | **Own Trip** | No | No |
| Submit Delivery Receipt | Oversight | Oversight | Read | Read | **Own Pkg** | Assigned | No | No | No |
| Assign Installation Tasks | Oversight | Oversight | No | No | **Own Org** | Assigned | No | No | No |
| Submit Installation Evidence | No | No | No | No | No | No | No | **Assigned** | No |
| Review Installation / QC | Yes | Yes | No | No | **Own Org** | Supervisor | No | No | No |
| Delete Surveys / Users | **Yes** | No | No | No | No | No | No | No | No |

---

## 3. Mandatory Negative RLS Test Suite
Every table must pass automated/SQL negative tests before release:
1. **Cross-Trader Isolation**: Trader A querying `consignments`, `consignment_items`, `loading_tasks`, or `products` belonging to Trader B returns `0` rows and `UPDATE`/`INSERT` fails with RLS violation.
2. **Cross-Vendor Isolation**: Vendor A querying `installation_tasks`, `installation_evidence`, or `delivery_receipts` belonging to Vendor B returns `0` rows.
3. **Unassigned Project Isolation**: An organization not in `project_participants` for Project X cannot read Project X's `surveys`, `supply_packages`, or `trips`.
4. **Installer Task Isolation**: Installer A cannot `SELECT`, `UPDATE`, or `INSERT` `installation_evidence` for a task assigned to Installer B.
5. **Driver Trip Isolation**: Driver A cannot read `driver_checkpoints` or `trips` assigned to Driver B.
6. **Privilege Escalation Prevention**: Trader/Vendor/Agent/Driver calling `approve_consignment_dispatch` or `deleteSurveyAction` is rejected at both Server Action and PostgreSQL RPC layers.
