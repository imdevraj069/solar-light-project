# 06 — Target Architecture

## Recommended Baseline Architecture
Keep the **3-application, 1-shared-Supabase** modular architecture without introducing microservices:

```mermaid
flowchart TB
    subgraph Clients["Client Applications"]
        ADMIN["Next.js Admin Panel\n(Surya Sangam Oversight)"]
        HUB["Next.js Management Hub\n(Trader & Vendor Portals)"]
        FLUTTER["Flutter Field App\n(Agent / Driver / Installer)"]
    end

    subgraph Backend["Shared Supabase Backend (iqpihrydgirnqhuxrdtm)"]
        AUTH["Supabase Auth + JWT"]
        PG["PostgreSQL + RLS + Transactional RPCs"]
        RT["Supabase Realtime\n(driver-stream:<token>)"]
        EF["Edge Functions\n(Google Drive Upload / Finalize)"]
        ST["Supabase Storage (Optional Private Docs)"]
    end

    ADMIN --> AUTH & PG & RT
    HUB --> AUTH & PG & RT & EF
    FLUTTER --> AUTH & PG & RT & EF
```

## Ownership Boundaries
- **Admin Panel vs. Management Hub**: Keep as two separate Next.js deployments sharing Supabase Auth + PostgreSQL. Admin Panel owns platform governance (projects, partners, supply package creation, survey/cluster oversight, dispatch clearance, super-admin deletes). Management Hub owns Trader (`/trader/*`) and Vendor (`/vendor/*`) daily operations.
- **Database & RLS**: PostgreSQL owns all business state, foreign keys, uniqueness invariants, and tenant isolation via RLS (`Role + Org Membership + Project Participant`).
- **Media**: Google Drive via Edge Functions (`create-upload-session`, `finalize-upload`) for field photos/videos, with task/entity ownership validation; sensitive commercial docs (E-way bills, agreements) should use private Supabase Storage or restricted Drive folders.
