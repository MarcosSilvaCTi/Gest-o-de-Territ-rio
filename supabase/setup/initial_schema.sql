-- OPTIONAL BASE SCHEMA for a brand-new Supabase project only.
-- Do not run this to replace an existing database. Review the schema first.
-- Then apply ../migrations in filename order.

create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.territories (
  id uuid primary key default gen_random_uuid(),
  number integer not null,
  description text,
  current_person_id uuid references public.people(id) on delete set null,
  current_assigned_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  territory_id uuid not null references public.territories(id) on delete restrict,
  person_id uuid not null references public.people(id) on delete restrict,
  assigned_at timestamptz not null default now()
);

create table if not exists public.completions (
  id uuid primary key default gen_random_uuid(),
  territory_id uuid not null references public.territories(id) on delete restrict,
  person_id uuid not null references public.people(id) on delete restrict,
  completed_at timestamptz not null,
  week_start date not null,
  whatsapp_message_id text,
  original_message text,
  created_at timestamptz not null default now()
);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_type text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Deliberately no global UNIQUE(number): number is scoped by congregation
-- in the multi-congregation migration.
