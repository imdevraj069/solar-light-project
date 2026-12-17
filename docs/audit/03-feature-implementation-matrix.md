# 03 — Feature Implementation & Service Integration Matrix

## 1. Service-by-Service Integration Matrix (Management Hub)

| Service File | Current Backend | Target Backend | Status |
| :--- | :--- | :--- | :--- |
| `trader/authService.ts` | Supabase Auth (`signInWithPassword`) + legacy cookies | Supabase Auth + SSR cookies | `PARTIALLY_IMPLEMENTED` |
| `management/staffAuthService.ts` | Supabase Auth (`signInWithPassword`) + legacy cookies | Supabase Auth + SSR cookies | `PARTIALLY_IMPLEMENTED` |
| `trader/productService.ts` | `localStore` (`localStorage`) | Supabase (`products`) | `MOCK_ONLY` |
| `trader/traderConsignmentService.ts` | `localStore` (`localStorage`) | Supabase (`consignments`, `consignment_items`) | `MOCK_ONLY` |
| `shared/consignmentCore.ts` | `localStore` (`localStorage`) | Supabase (`consignments`, `consignment_items`) | `MOCK_ONLY` |
| `shared/mediaService.ts` | Browser-local / IndexedDB | Google Drive Edge Functions / Supabase Storage | `MOCK_ONLY` |
| `shared/localStore.ts` | `window.localStorage` | Remove for business data (keep UI prefs only) | `MOCK_ONLY` |
| `shared/apiClient.ts` | Local latency simulator | Supabase / Next.js Server Actions | `MOCK_ONLY` |
| `management/consignmentAdminService.ts` | `localStore` + `seedData` | Supabase (`consignments`, `audit_logs`) | `MOCK_ONLY` |
| `management/partnerService.ts` | `localStore` + `seedData` | Supabase (`organizations`, `organization_members`) | `MOCK_ONLY` |
| `management/verificationService.ts` | `localStore` + `seedData` | Supabase RPCs | `MOCK_ONLY` |
| `management/trackingService.ts` | `localStore` + `seedData` | Supabase (`driver_tracking`, `driver_checkpoints`, Realtime) | `MOCK_ONLY` |
| `management/receiptService.ts` | `localStore` + `seedData` | Supabase (`delivery_receipts`) | `MOCK_ONLY` |
| `management/discrepancyService.ts` | `localStore` + `seedData` | Supabase (`discrepancies`) | `MOCK_ONLY` |
| `management/installationService.ts` | `localStore` + `seedData` | Supabase (`installation_tasks`, `installation_evidence`) | `MOCK_ONLY` |
| `management/qcService.ts` | `localStore` + `seedData` | Supabase (`qc_inspections`) | `MOCK_ONLY` |
| `management/alertService.ts` | `localStore` + `seedData` | Supabase (`notifications` / SLA queries) | `MOCK_ONLY` |
| `management/auditService.ts` | `localStore` + `seedData` | Supabase (`audit_logs`) | `MOCK_ONLY` |
| `management/notificationService.ts` | `localStore` + `seedData` | Supabase (`notifications`) | `MOCK_ONLY` |
| `management/paymentService.ts` | `localStore` + `seedData` | Out of Phase 1 scope (candidate module) | `MOCK_ONLY` |
| `management/reportService.ts` | `localStore` + `seedData` | Supabase aggregate queries | `MOCK_ONLY` |
| `management/settingsService.ts` | `localStore` + `seedData` | Supabase / Admin config | `MOCK_ONLY` |
| `management/simulationService.ts` | `localStore` + `seedData` | Dev-only simulator | `MOCK_ONLY` |

---

## 2. Business Workflow Coverage Matrix

| Workflow Stage | Admin Panel | Management Hub | Flutter App | Overall Status |
| :--- | :--- | :--- | :--- | :--- |
| 1. Project & Village Setup | Real Supabase (`projects/actions.ts`) | `seedData` | Reads `projects` | `IMPLEMENTED_BUT_UNTESTED` |
| 2. Org & Member Onboarding | Real Supabase (`partners/actions.ts`) | `MOCK_ONLY` | N/A | `PARTIALLY_IMPLEMENTED` |
| 3. Supply Package Assignment | Real Supabase (`consignments/actions.ts`) | `MOCK_ONLY` | N/A | `PARTIALLY_IMPLEMENTED` |
| 4. Site Survey & Shifting | Real Supabase (`submit_survey_review` RPC) | N/A | Real Supabase + SQLite + Drive | `IMPLEMENTED_BUT_UNTESTED` |
| 5. Trader Consignment & Loading | Basic list/create (`consignments/actions.ts`) | `MOCK_ONLY` (5-step wizard UI) | Missing (no Trader loading role) | `MOCK_ONLY` |
| 6. Admin Dispatch Verification | Basic status update (no trip creation) | `MOCK_ONLY` | N/A | `PARTIALLY_IMPLEMENTED` |
| 7. Driver Trip & Live Tracking | Real Supabase (`drivers/actions.ts`, `/track/[token]`) | `MOCK_ONLY` | Real Realtime Broadcast + GPS | `IMPLEMENTED_BUT_UNTESTED` |
| 8. Delivery Receipt & Discrepancy | Table exists (`delivery_receipts`) | `MOCK_ONLY` | Missing | `PARTIALLY_IMPLEMENTED` |
| 9. Vendor Installation & Evidence | Basic create task + QC (`installations/actions.ts`) | `/vendor/dashboard` stub + `MOCK_ONLY` | `InstallerDashboardScreen` (needs upload fix & offline queue) | `PARTIALLY_IMPLEMENTED` |
| 10. QC & Final Handover | `submitQcInspectionAction` | `MOCK_ONLY` | Missing | `PARTIALLY_IMPLEMENTED` |
