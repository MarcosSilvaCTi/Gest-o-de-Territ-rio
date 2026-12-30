-- Administrador da congregação altera somente o nome e o local de saída.
create or replace function public.update_congregation_settings(
  p_congregation_id uuid,
  p_name text,
  p_default_departure text
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_congregation_admin(p_congregation_id) then
    raise exception 'You do not have permission to change this congregation';
  end if;
  if nullif(trim(p_name), '') is null then
    raise exception 'Congregation name is required';
  end if;
  update public.congregations
  set name = trim(p_name), default_departure = coalesce(trim(p_default_departure), '')
  where id = p_congregation_id;
  if not found then
    raise exception 'Congregation not found';
  end if;
end;
$$;
revoke all on function public.update_congregation_settings(uuid, text, text) from public;
grant execute on function public.update_congregation_settings(uuid, text, text) to authenticated;

-- Sem congregação informada, a gravação passa a dar erro em vez de ir para a de exemplo.
alter table public.people alter column congregation_id drop default;
alter table public.territories alter column congregation_id drop default;
alter table public.assignments alter column congregation_id drop default;
alter table public.completions alter column congregation_id drop default;
alter table public.webhook_events alter column congregation_id drop default;
