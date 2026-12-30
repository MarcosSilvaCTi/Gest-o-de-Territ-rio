-- Extensão aditiva para separar os dados por congregação.
-- Adjust this generic sample congregation to your installation before running.

create table if not exists public.congregations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null,
  state text not null default 'CE',
  territory_count integer not null default 0 check (territory_count >= 0),
  default_departure text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint congregations_name_city_state_key unique (name, city, state)
);
alter table public.congregations add column if not exists default_departure text not null default '';

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.congregation_memberships (
  id uuid primary key default gen_random_uuid(),
  congregation_id uuid not null references public.congregations(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text not null default '',
  role text not null default 'requester' check (role in ('requester', 'admin')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  constraint congregation_memberships_congregation_user_key unique (congregation_id, user_id)
);

alter table public.people
  add column if not exists congregation_id uuid references public.congregations(id),
  add column if not exists archived_at timestamptz;
alter table public.territories
  add column if not exists congregation_id uuid references public.congregations(id),
  add column if not exists archived_at timestamptz;
alter table public.assignments
  add column if not exists congregation_id uuid references public.congregations(id);
alter table public.completions
  add column if not exists congregation_id uuid references public.congregations(id);
alter table public.webhook_events
  add column if not exists congregation_id uuid references public.congregations(id);

insert into public.congregations (name, city, state)
values ('Congregação de exemplo', 'Fortaleza', 'CE')
on conflict (name, city, state) do nothing;

do $$
declare
  sample_congregation_id uuid;
begin
  select id into strict sample_congregation_id
  from public.congregations
  where name = 'Congregação de exemplo' and city = 'Fortaleza' and state = 'CE';

  update public.people set congregation_id = sample_congregation_id where congregation_id is null;
  update public.territories set congregation_id = sample_congregation_id where congregation_id is null;
  update public.assignments set congregation_id = sample_congregation_id where congregation_id is null;
  update public.completions set congregation_id = sample_congregation_id where congregation_id is null;
  update public.webhook_events set congregation_id = sample_congregation_id where congregation_id is null;

  update public.congregations
  set territory_count = coalesce((select max(number) from public.territories where congregation_id = sample_congregation_id), 0)
  where id = sample_congregation_id;

  -- Keep the currently deployed single-congregation app working while the new frontend is published.
  execute format('alter table public.people alter column congregation_id set default %L::uuid', sample_congregation_id);
  execute format('alter table public.territories alter column congregation_id set default %L::uuid', sample_congregation_id);
  execute format('alter table public.assignments alter column congregation_id set default %L::uuid', sample_congregation_id);
  execute format('alter table public.completions alter column congregation_id set default %L::uuid', sample_congregation_id);
  execute format('alter table public.webhook_events alter column congregation_id set default %L::uuid', sample_congregation_id);
end;
$$;

alter table public.people alter column congregation_id set not null;
alter table public.territories alter column congregation_id set not null;
alter table public.assignments alter column congregation_id set not null;
alter table public.completions alter column congregation_id set not null;
alter table public.webhook_events alter column congregation_id set not null;

-- auth_user_id was globally unique in the single-congregation version.
-- A user may have a separate local profile in each congregation.
alter table public.people drop constraint if exists people_auth_user_id_key;
drop index if exists public.people_auth_user_id_key;
create unique index if not exists people_congregation_auth_user_key
  on public.people (congregation_id, auth_user_id) where auth_user_id is not null;

create unique index if not exists territories_id_congregation_key
  on public.territories (id, congregation_id);
create unique index if not exists people_id_congregation_key
  on public.people (id, congregation_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assignments_territory_congregation_fkey') then
    alter table public.assignments add constraint assignments_territory_congregation_fkey
      foreign key (territory_id, congregation_id) references public.territories (id, congregation_id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assignments_person_congregation_fkey') then
    alter table public.assignments add constraint assignments_person_congregation_fkey
      foreign key (person_id, congregation_id) references public.people (id, congregation_id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'completions_territory_congregation_fkey') then
    alter table public.completions add constraint completions_territory_congregation_fkey
      foreign key (territory_id, congregation_id) references public.territories (id, congregation_id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'completions_person_congregation_fkey') then
    alter table public.completions add constraint completions_person_congregation_fkey
      foreign key (person_id, congregation_id) references public.people (id, congregation_id) not valid;
  end if;
end;
$$;

alter table public.assignments validate constraint assignments_territory_congregation_fkey;
alter table public.assignments validate constraint assignments_person_congregation_fkey;
alter table public.completions validate constraint completions_territory_congregation_fkey;
alter table public.completions validate constraint completions_person_congregation_fkey;

-- Territory numbers are unique inside a congregation, not across all congregations.
do $$
declare
  constraint_name text;
  index_name text;
begin
  for constraint_name in
    select conname from pg_constraint
    where conrelid = 'public.territories'::regclass and contype = 'u'
      and regexp_replace(pg_get_constraintdef(oid), '\s+', '', 'g') = 'UNIQUE(number)'
  loop
    execute format('alter table public.territories drop constraint %I', constraint_name);
  end loop;
  for index_name in
    select indexrelid::regclass::text from pg_index
    where indrelid = 'public.territories'::regclass and indisunique and indnatts = 1
      and pg_get_indexdef(indexrelid) ~ '\(number\)'
  loop
    execute format('drop index if exists %s', index_name);
  end loop;
end;
$$;
create unique index if not exists territories_congregation_number_key
  on public.territories (congregation_id, number);

insert into public.congregation_memberships (congregation_id, user_id, name, phone, role, status, decided_at)
select p.congregation_id, p.auth_user_id, p.name, p.phone, 'admin', 'approved', now()
from public.people as p
where p.auth_user_id is not null and p.role = 'admin' and p.active = true
on conflict (congregation_id, user_id) do nothing;

-- Template setup: after creating your own Auth user, add its UID to platform_admins.
-- Example SQL is documented in README.md.

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create or replace function public.is_congregation_admin(target_congregation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select public.is_platform_admin() or exists (
    select 1
    from public.congregation_memberships as membership
    where membership.user_id = auth.uid()
      and membership.congregation_id = target_congregation_id
      and membership.status = 'approved'
      and membership.role = 'admin'
  );
$$;

revoke all on function public.is_platform_admin() from public;
revoke all on function public.is_congregation_admin(uuid) from public;
grant execute on function public.is_platform_admin() to anon, authenticated;
grant execute on function public.is_congregation_admin(uuid) to anon, authenticated;

create or replace function public.set_congregation_territory_count(p_congregation_id uuid, p_count integer)
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  next_number integer;
begin
  if not public.is_congregation_admin(p_congregation_id) then
    raise exception 'You do not have permission to change this congregation';
  end if;
  if p_count < 0 or p_count > 10000 then
    raise exception 'Territory count must be between 0 and 10000';
  end if;

  if exists (
    select 1
    from public.territories as territory
    join lateral (
      select assignment.person_id, assignment.assigned_at
      from public.assignments as assignment
      where assignment.territory_id = territory.id
        and assignment.congregation_id = p_congregation_id
      order by assignment.assigned_at desc
      limit 1
    ) as latest_assignment on true
    where territory.congregation_id = p_congregation_id
      and territory.number > p_count
      and territory.archived_at is null
      and not exists (
        select 1 from public.completions as completion
        where completion.territory_id = territory.id
          and completion.congregation_id = p_congregation_id
          and completion.completed_at >= latest_assignment.assigned_at
      )
  ) or exists (
    select 1
    from public.territories as territory
    where territory.congregation_id = p_congregation_id
      and territory.number > p_count
      and territory.archived_at is null
      and territory.current_person_id is not null
      and not exists (
        select 1 from public.completions as completion
        where completion.territory_id = territory.id
          and completion.congregation_id = p_congregation_id
          and completion.completed_at >= coalesce(territory.current_assigned_at, territory.created_at)
      )
  ) then
    raise exception 'Complete the assigned territories above the new count before archiving them';
  end if;

  for next_number in 1..p_count loop
    insert into public.territories (congregation_id, number, archived_at)
    values (p_congregation_id, next_number, null)
    on conflict (congregation_id, number) do update set archived_at = null;
  end loop;

  update public.territories
  set archived_at = coalesce(archived_at, now())
  where congregation_id = p_congregation_id and number > p_count;

  update public.congregations
  set territory_count = p_count
  where id = p_congregation_id;
  return p_count;
end;
$$;
revoke all on function public.set_congregation_territory_count(uuid, integer) from public;
grant execute on function public.set_congregation_territory_count(uuid, integer) to authenticated;

create or replace function public.create_congregation_with_admin(
  p_name text,
  p_city text,
  p_admin_user_id uuid,
  p_admin_name text,
  p_admin_phone text
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  new_congregation_id uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform administrator can create congregations';
  end if;
  insert into public.congregations (name, city, state, territory_count)
  values (trim(p_name), trim(p_city), 'CE', 0)
  returning id into new_congregation_id;

  insert into public.congregation_memberships (
    congregation_id, user_id, name, phone, role, status, decided_at, decided_by
  ) values (
    new_congregation_id, p_admin_user_id, trim(p_admin_name), trim(p_admin_phone), 'admin', 'approved', now(), auth.uid()
  );

  insert into public.people (congregation_id, auth_user_id, name, phone, active, role)
  values (new_congregation_id, p_admin_user_id, trim(p_admin_name), trim(p_admin_phone), true, 'admin');

  return new_congregation_id;
end;
$$;
revoke all on function public.create_congregation_with_admin(text, text, uuid, text, text) from public;
grant execute on function public.create_congregation_with_admin(text, text, uuid, text, text) to authenticated;

alter table public.congregations enable row level security;
alter table public.platform_admins enable row level security;
alter table public.congregation_memberships enable row level security;
alter table public.webhook_events enable row level security;

grant select on public.congregations to anon, authenticated;
grant all on public.congregations to authenticated;
grant select on public.platform_admins to authenticated;
grant all on public.platform_admins to authenticated;
grant select, insert, update on public.congregation_memberships to authenticated;

drop policy if exists congregations_public_list on public.congregations;
drop policy if exists congregations_platform_admin_manage on public.congregations;
create policy congregations_public_list on public.congregations
  for select to anon, authenticated using (active = true or public.is_platform_admin());
drop policy if exists congregations_platform_admin_manage on public.congregations;
create policy congregations_platform_admin_manage on public.congregations
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists platform_admins_read_self on public.platform_admins;
drop policy if exists platform_admins_platform_manage on public.platform_admins;
create policy platform_admins_read_self on public.platform_admins
  for select to authenticated using (user_id = auth.uid());
drop policy if exists platform_admins_platform_manage on public.platform_admins;
create policy platform_admins_platform_manage on public.platform_admins
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists memberships_read_self_or_admin on public.congregation_memberships;
drop policy if exists memberships_request_self on public.congregation_memberships;
drop policy if exists memberships_platform_insert on public.congregation_memberships;
drop policy if exists memberships_admin_manage on public.congregation_memberships;
drop policy if exists memberships_platform_manage on public.congregation_memberships;
create policy memberships_read_self_or_admin on public.congregation_memberships
  for select to authenticated
  using (user_id = auth.uid() or public.is_congregation_admin(congregation_id));
drop policy if exists memberships_request_self on public.congregation_memberships;
create policy memberships_request_self on public.congregation_memberships
  for insert to authenticated
  with check (user_id = auth.uid() and role = 'requester' and status = 'pending');
drop policy if exists memberships_platform_insert on public.congregation_memberships;
create policy memberships_platform_insert on public.congregation_memberships
  for insert to authenticated
  with check (public.is_platform_admin());
drop policy if exists memberships_admin_manage on public.congregation_memberships;
create policy memberships_admin_manage on public.congregation_memberships
  for update to authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));
drop policy if exists memberships_platform_manage on public.congregation_memberships;
create policy memberships_platform_manage on public.congregation_memberships
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- Remove the single-congregation policies and replace them with tenant-scoped access.
drop policy if exists territory_admin_access on public.people;
drop policy if exists territory_admin_gate on public.people;
drop policy if exists territory_admin_access on public.territories;
drop policy if exists territory_admin_gate on public.territories;
drop policy if exists territory_admin_access on public.assignments;
drop policy if exists territory_admin_gate on public.assignments;
drop policy if exists territory_admin_access on public.completions;
drop policy if exists territory_admin_gate on public.completions;
drop policy if exists territory_admin_access on public.webhook_events;
drop policy if exists territory_admin_gate on public.webhook_events;
drop policy if exists congregation_admin_manage_people on public.people;
drop policy if exists congregation_scope_people on public.people;
drop policy if exists congregation_admin_manage_territories on public.territories;
drop policy if exists congregation_scope_territories on public.territories;
drop policy if exists congregation_admin_manage_assignments on public.assignments;
drop policy if exists congregation_scope_assignments on public.assignments;
drop policy if exists congregation_admin_manage_completions on public.completions;
drop policy if exists congregation_scope_completions on public.completions;
drop policy if exists congregation_admin_manage_webhook_events on public.webhook_events;
drop policy if exists congregation_scope_webhook_events on public.webhook_events;

create policy congregation_admin_manage_people on public.people
  as permissive for all to authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));
create policy congregation_scope_people on public.people
  as restrictive for all to anon, authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));

create policy congregation_admin_manage_territories on public.territories
  as permissive for all to authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));
create policy congregation_scope_territories on public.territories
  as restrictive for all to anon, authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));

create policy congregation_admin_manage_assignments on public.assignments
  as permissive for all to authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));
create policy congregation_scope_assignments on public.assignments
  as restrictive for all to anon, authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));

create policy congregation_admin_manage_completions on public.completions
  as permissive for all to authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));
create policy congregation_scope_completions on public.completions
  as restrictive for all to anon, authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));

create policy congregation_admin_manage_webhook_events on public.webhook_events
  as permissive for all to authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));
create policy congregation_scope_webhook_events on public.webhook_events
  as restrictive for all to anon, authenticated
  using (public.is_congregation_admin(congregation_id))
  with check (public.is_congregation_admin(congregation_id));

create index if not exists people_congregation_name_idx on public.people (congregation_id, name);
create index if not exists territories_congregation_number_idx on public.territories (congregation_id, number);
create index if not exists assignments_congregation_assigned_idx on public.assignments (congregation_id, assigned_at desc);
create index if not exists completions_congregation_completed_idx on public.completions (congregation_id, completed_at desc);
create index if not exists congregation_memberships_user_status_idx on public.congregation_memberships (user_id, status);
