# 12 — Release Readiness Checklist

- [ ] `SUPABASE_SERVICE_ROLE_KEY` rotated (if exposed in ZIP) and excluded from all archives/Git.
- [ ] Full 25-table live Supabase schema, functions, triggers, and RLS policies exported into `supabase/migrations/`.
- [ ] `createAgentAction` and `createDriverAction` roll back Auth user on any secondary table failure.
- [ ] Management Hub `middleware.ts` enforces Supabase Auth JWTs on `/trader/*`, `/vendor/*`, and `/management/*`.
- [ ] Management Hub operational services (`traderConsignmentService`, `productService`, `verificationService`, `receiptService`, `discrepancyService`, `installationService`, `qcService`) migrated from `localStorage` to Supabase.
- [ ] Flutter `InstallerDashboardScreen` aborts submission on Drive upload failure, calls `finalize-upload`, and queues offline retries in `LocalDb`.
- [ ] Cross-organization RLS negative tests pass for Trader, Vendor, Driver, and Installer roles.
- [ ] Full 30-step Prayagraj Pilot Acceptance Test passed end-to-end.
