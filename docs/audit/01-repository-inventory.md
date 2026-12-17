# 01 — Repository Inventory

## Ecosystem Verticals

| Vertical | Local Path | Stack | Purpose |
| :--- | :--- | :--- | :--- |
| **Admin Panel** | `/srv/external/solar-light-project` | Next.js 16, React, TypeScript, Tailwind, Leaflet, `@supabase/ssr` | Surya Sangam central operations & oversight |
| **Management Hub** | `/home/dev/Documents/survey-app/suryanexa-Solar-street-management-main` | Next.js 16, React, TypeScript, Tailwind, Leaflet, `@supabase/ssr` | Trader Portal (`/trader/*`), Management Console (`/management/*`), Vendor Dashboard (`/vendor/*`) |
| **Flutter Field App** | `/home/dev/Documents/survey-app/solar_field_app` | Flutter (Dart), `supabase_flutter`, `sqflite`, `dio`, `geolocator`, `camera` | Ground app for Agent, Driver, and Installer roles |

---

## 1. Admin Panel (`/srv/external/solar-light-project`)
- **App Routes (`src/app/`)**:
  - Public/Auth: `/login`, `/track/[token]`, `/api/resolve-map-url`
  - Admin Workspace: `/admin`, `/admin/projects`, `/admin/partners`, `/admin/agents`, `/admin/surveys`, `/admin/locations`, `/admin/clusters`, `/admin/drivers`, `/admin/consignments`, `/admin/installations`, `/admin/reports`, `/admin/settings`
  - Placeholders: `/trader`, `/vendor`
- **Feature Modules (`src/features/`)**: `agents`, `clusters`, `consignments`, `drivers`, `installations`, `locations`, `partners`, `projects`, `surveys`
- **Auth & DB (`src/lib/`)**: `auth/dal.ts`, `supabase/admin.ts`, `supabase/client.ts`, `supabase/server.ts`, `src/proxy.ts`, `src/types/database.ts`
- **Migrations (`supabase/migrations/`)**: `20261212000000_admin_portal_foundation.sql`
- **Public Artifacts**: `public/solar-field-survey.apk`

## 2. Management Hub (`/home/dev/Documents/survey-app/suryanexa-Solar-street-management-main`)
- **App Routes (`src/app/`)**:
  - Auth: `/login`, `/signup`, `/management/login`
  - Trader Portal: `/trader/dashboard`, `/trader/consignments`, `/trader/consignments/new`, `/trader/consignments/[id]`, `/trader/profile`
  - Vendor Portal: `/vendor/dashboard`
  - Management Console: `/management/dashboard`, `/management/partners`, `/management/consignments`, `/management/consignments/[id]`, `/management/verification`, `/management/verification/[id]`, `/management/tracking`, `/management/discrepancies`, `/management/discrepancies/[id]`, `/management/installations`, `/management/installations/[siteId]`, `/management/qc`, `/management/payments`, `/management/reports`, `/management/notifications`, `/management/audit`, `/management/settings/*`, `/management/dev/simulator`
- **Services (`src/services/`)**:
  - `trader/`: `authService.ts`, `productService.ts`, `traderConsignmentService.ts`
  - `management/`: `alertService.ts`, `auditService.ts`, `consignmentAdminService.ts`, `discrepancyService.ts`, `installationService.ts`, `notificationService.ts`, `partnerService.ts`, `paymentService.ts`, `qcService.ts`, `receiptService.ts`, `reportService.ts`, `seedData.ts`, `settingsService.ts`, `simulationService.ts`, `staffAuthService.ts`, `trackingService.ts`, `verificationService.ts`
  - `shared/`: `apiClient.ts`, `authShared.ts`, `consignmentCore.ts`, `localStore.ts`, `mediaService.ts`
- **Supabase Clients (`src/lib/supabase/`)**: `client.ts`, `server.ts`
- **Middleware**: `src/middleware.ts`

## 3. Flutter Field App (`/home/dev/Documents/survey-app/solar_field_app`)
- **Core & Data**: `lib/core/config/app_config.dart`, `lib/data/local/local_db.dart`, `lib/data/models/survey_model.dart`, `lib/main.dart`
- **Features**:
  - `auth/login_screen.dart`
  - `capture/camera_capture_screen.dart`, `capture/survey_form_screen.dart`
  - `dashboard/home_dashboard_screen.dart`, `dashboard/survey_detail_screen.dart`
  - `shifting/shifting_screen.dart`
  - `profile/profile_screen.dart`
  - `driver/driver_dashboard_screen.dart`
  - `installer/installer_dashboard_screen.dart`
- **Services**: `driver_tracking_service.dart`, `image_processing_service.dart`, `location_service.dart`, `sync_service.dart`
- **Supabase**: `supabase/migrations/001_initial_schema.sql`, `supabase/functions/create-upload-session/index.ts`, `supabase/functions/finalize-upload/index.ts`
