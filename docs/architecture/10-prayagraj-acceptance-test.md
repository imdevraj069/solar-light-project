# 10 — Prayagraj End-to-End Acceptance Test Plan

Use dedicated **test organizations** and **test accounts** (no real dispatch or financial release).

## First Vertical Slice Gate (Phases 0–4a)
1. Admin logs in $\rightarrow$ creates Test Trader Org & Test Vendor Org $\rightarrow$ creates Owner accounts.
2. Admin assigns both orgs to Prayagraj (`project_participants`) and creates `supply_packages` row.
3. Trader Owner logs into Management Hub $\rightarrow$ adds warehouse staff $\rightarrow$ creates consignment with `consignment_items` $\rightarrow$ assigns `loading_tasks`.
4. Warehouse staff log in $\rightarrow$ record `loaded_qty` + upload loading photo/video $\rightarrow$ Trader uploads E-way bill, vehicle, driver $\rightarrow$ submits consignment.
5. Admin inspects evidence & approves dispatch via `approve_consignment_dispatch` RPC $\rightarrow$ `consignments.status = 'cleared'`, `trips` (`assigned`) + `driver_checkpoints` + `audit_logs` created atomically.

## Full E2E Continuation (Phases 4b–7)
6. Driver logs into Flutter $\rightarrow$ sees assigned Prayagraj trip & checkpoints $\rightarrow$ starts tracking within 1 km of origin $\rightarrow$ Admin, Trader, and Vendor view live stream.
7. Driver completes trip at destination $\rightarrow$ Vendor submits `delivery_receipts` with `received_qty` $\rightarrow$ mismatch creates `discrepancies` record.
8. Vendor Owner assigns `installation_tasks` to Test Installer $\rightarrow$ Installer logs into Flutter, sees only assigned tasks, captures photo + remarks, uploads to Drive (`finalize-upload` succeeds), task moves to `submitted_for_review`.
9. Vendor Supervisor / Admin reviews evidence & approves $\rightarrow$ QC Inspector completes `qc_inspections` $\rightarrow$ `audit_logs` shows full trail.

## Mandatory Negative & Failure-Recovery Tests
- **Cross-Org RLS**: Trader A cannot read Trader B's consignments/products; Vendor A cannot read Vendor B's installation tasks/receipts.
- **Unassigned User**: Installer A cannot read or submit Installer B's task; Driver A cannot read Driver B's trip.
- **Unauthorized RPC**: Trader/Vendor/Driver calling `approve_consignment_dispatch` or `deleteSurveyAction` fails at PostgreSQL RPC & Server Action layers.
- **Upload Failure**: Simulating `create-upload-session` failure in Flutter **must not** insert `installation_evidence` or change `installation_tasks.status`.
- **Idempotency**: Re-sending the same `idempotency_key` for dispatch approval, receipt submission, or evidence upload does not create duplicate rows.
- **Regression**: Existing Agent survey capture, 20m GPS shifting resubmission, and Driver background tracking remain 100% functional.
