-- Let the platform administrator register a congregation before its first
-- administrator has created an Auth account. That person requests access later.
create or replace function public.create_congregation(
  p_name text,
  p_city text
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

  if nullif(trim(p_name), '') is null or nullif(trim(p_city), '') is null then
    raise exception 'Congregation name and city are required';
  end if;

  insert into public.congregations (name, city, state, territory_count)
  values (trim(p_name), trim(p_city), 'CE', 0)
  returning id into new_congregation_id;

  return new_congregation_id;
end;
$$;

revoke all on function public.create_congregation(text, text) from public;
grant execute on function public.create_congregation(text, text) to authenticated;
