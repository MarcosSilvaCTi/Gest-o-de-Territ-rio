-- Extensão aditiva: mantém os dados e tabelas existentes.
-- Execute no SQL Editor do Supabase depois de revisar as políticas atuais.
alter table public.assignments
  add column if not exists departure text;

alter table public.people
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null,
  add column if not exists role text not null default 'participant';

alter table public.people
  drop constraint if exists people_role_check;
alter table public.people
  add constraint people_role_check check (role in ('participant', 'admin'));

comment on column public.assignments.departure is 'Local ou ponto de saída da designação.';
comment on column public.people.auth_user_id is 'Conta Supabase Auth vinculada à pessoa.';
comment on column public.people.role is 'Papel de acesso no sistema.';
