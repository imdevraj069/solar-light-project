-- Solar Operations Portal: Non-destructive extension of existing Supabase schema
-- Safe to run on the shared Flutter + Next.js Supabase project (iqpihrydgirnqhuxrdtm)

-- 1. User Roles (supports multiple roles per user: super_admin, admin, agent, trader, vendor, installer)
create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('super_admin', 'admin', 'agent', 'trader', 'vendor', 'installer')),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

-- 2. Extend projects table for multi-project management (Prayagraj, Aurangabad, etc.)
alter table public.projects
  add column if not exists code text,
  add column if not exists district text,
  add column if not exists state text,
  add column if not exists status text not null default 'active';

-- 3. Project-Agent assignments (agents are scoped to projects)
create table if not exists public.project_agents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  agent_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'inactive')),
  assigned_at timestamptz not null default now(),
  unique (project_id, agent_id)
);

-- 4. Standardise survey review_status & shifting link
alter table public.surveys
  add column if not exists superseded_by_survey_id uuid references public.surveys(id);

-- 5. Append-only survey reviews
create table if not exists public.survey_reviews (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.surveys(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id),
  decision text not null check (decision in ('submitted', 'under_review', 'approved', 'rejected', 'shifting_requested', 'superseded')),
  reason text,
  revision_reference text,
  created_at timestamptz not null default now()
);

-- 6. Audit logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

-- 7. Helper function to check admin role in RLS
create or replace function public.is_admin(uid uuid)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = uid
      and role in ('super_admin', 'admin')
      and status = 'active'
  );
$$;

-- 8. Enable RLS on new tables
alter table public.user_roles enable row level security;
alter table public.project_agents enable row level security;
alter table public.survey_reviews enable row level security;
alter table public.audit_logs enable row level security;

-- Policies for user_roles
create policy "Users can read own roles" on public.user_roles
  for select using (auth.uid() = user_id or public.is_admin(auth.uid()));

create policy "Admins can manage user_roles" on public.user_roles
  for all using (public.is_admin(auth.uid()));

-- Policies for project_agents
create policy "Agents can read own project assignments" on public.project_agents
  for select using (auth.uid() = agent_id or public.is_admin(auth.uid()));

create policy "Admins can manage project_agents" on public.project_agents
  for all using (public.is_admin(auth.uid()));

-- Policies for survey_reviews
create policy "Authenticated users can read survey_reviews" on public.survey_reviews
  for select using (auth.uid() is not null);

create policy "Admins can insert survey_reviews" on public.survey_reviews
  for insert with check (public.is_admin(auth.uid()));

-- Policies for audit_logs
create policy "Admins can read audit_logs" on public.audit_logs
  for select using (public.is_admin(auth.uid()));

create policy "Admins can insert audit_logs" on public.audit_logs
  for insert with check (public.is_admin(auth.uid()));
