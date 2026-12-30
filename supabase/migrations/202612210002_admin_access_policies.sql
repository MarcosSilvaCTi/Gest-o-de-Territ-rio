-- Controle de acesso ao site: administradores autenticados podem ler e alterar dados.
-- O service_role usado por funções de servidor continua operando normalmente.
create or replace function public.is_territory_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.people
    where auth_user_id = auth.uid()
      and role = 'admin'
      and active = true
  );
$$;

revoke all on function public.is_territory_admin() from public;
grant execute on function public.is_territory_admin() to anon, authenticated;

alter table public.people enable row level security;
alter table public.territories enable row level security;
alter table public.assignments enable row level security;
alter table public.completions enable row level security;

-- Policies permissivas de administrador garantem o acesso após passar pelo bloqueio restritivo.
drop policy if exists territory_admin_access on public.people;
create policy territory_admin_access on public.people
  as permissive for all to authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());
drop policy if exists territory_admin_access on public.territories;
create policy territory_admin_access on public.territories
  as permissive for all to authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());
drop policy if exists territory_admin_access on public.assignments;
create policy territory_admin_access on public.assignments
  as permissive for all to authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());
drop policy if exists territory_admin_access on public.completions;
create policy territory_admin_access on public.completions
  as permissive for all to authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());

-- Bloqueios restritivos também neutralizam permissões públicas já existentes.
drop policy if exists territory_admin_gate on public.people;
create policy territory_admin_gate on public.people
  as restrictive for all to anon, authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());
drop policy if exists territory_admin_gate on public.territories;
create policy territory_admin_gate on public.territories
  as restrictive for all to anon, authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());
drop policy if exists territory_admin_gate on public.assignments;
create policy territory_admin_gate on public.assignments
  as restrictive for all to anon, authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());
drop policy if exists territory_admin_gate on public.completions;
create policy territory_admin_gate on public.completions
  as restrictive for all to anon, authenticated
  using (public.is_territory_admin()) with check (public.is_territory_admin());
