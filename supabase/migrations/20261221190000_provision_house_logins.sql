-- Liga cada colaborador ativo a um login da casa, à unidade e ao gerente.
-- Senha inicial padrão: Panela2026. A pessoa troca no próprio painel.

alter table public.house_accounts
  add column if not exists manager_collaborator_id uuid references public.collaborators (id) on delete set null,
  add column if not exists must_change_password boolean not null default true;

create index if not exists house_accounts_manager_idx
  on public.house_accounts (manager_collaborator_id);

create or replace function private.house_login_email(p_name text, p_id uuid, p_email text)
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_slug text;
begin
  if v_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     and v_email not in ('admin@panelavelha.com')
     and not exists (select 1 from public.staff_access s where lower(s.email) = v_email)
     and not exists (select 1 from public.house_accounts a where a.email = v_email) then
    return v_email;
  end if;

  v_slug := regexp_replace(lower(coalesce(p_name, 'colaborador')), '[^a-z0-9]+', '.', 'g');
  v_slug := trim(both '.' from v_slug);
  if v_slug = '' then
    v_slug := 'colaborador';
  end if;
  return left(v_slug, 40) || '.' || replace(p_id::text, '-', '') || '@acesso.panelavelha.com';
end;
$$;

revoke all on function private.house_login_email(text, uuid, text) from public, anon, authenticated;

do $$
declare
  v_person record;
  v_email text;
  v_role text;
begin
  for v_person in
    select c.id, c.unit_id, c.full_name, c.job_title, c.email
    from public.collaborators c
    where c.status = 'ativo'
      and not exists (select 1 from public.house_accounts a where a.collaborator_id = c.id)
    order by c.full_name
  loop
    v_email := private.house_login_email(v_person.full_name, v_person.id, v_person.email);
    v_role := case when v_person.job_title ~* '^gerente$' then 'gerente' else 'colaborador' end;
    insert into public.house_accounts (
      collaborator_id, unit_id, role, email, password_hash, active, must_change_password
    ) values (
      v_person.id,
      v_person.unit_id,
      v_role,
      v_email,
      extensions.crypt('Panela2026', extensions.gen_salt('bf')),
      true,
      true
    );
  end loop;
end $$;

update public.house_accounts a
set manager_collaborator_id = m.manager_id
from (
  select distinct on (c.unit_id) c.id as manager_id, c.unit_id
  from public.collaborators c
  where c.status = 'ativo'
    and c.job_title ~* '^gerente$'
  order by c.unit_id, c.hired_on nulls last, c.created_at, c.id
) m
where a.unit_id = m.unit_id;

create or replace function public.house_change_password(p_token text, p_current text, p_new text)
returns void
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_account public.house_accounts;
begin
  v_account := private.require_house_account(p_token);
  if v_account.password_hash is distinct from extensions.crypt(coalesce(p_current, ''), v_account.password_hash) then
    raise exception 'A senha atual não confere.';
  end if;
  if char_length(coalesce(p_new, '')) < 6 then
    raise exception 'A nova senha precisa ter pelo menos 6 caracteres.';
  end if;
  if p_new is not distinct from p_current then
    raise exception 'A nova senha precisa ser diferente da atual.';
  end if;
  update public.house_accounts
     set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf')),
         must_change_password = false,
         updated_at = now()
   where id = v_account.id;
end;
$$;

create or replace function public.house_me(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_account public.house_accounts;
  v_name text;
  v_unit text;
  v_title text;
  v_manager text;
begin
  v_account := private.require_house_account(p_token);
  select c.full_name, c.job_title, u.name
    into v_name, v_title, v_unit
  from public.collaborators c
  join public.units u on u.id = c.unit_id
  where c.id = v_account.collaborator_id;

  select g.full_name into v_manager
  from public.collaborators g
  where g.id = v_account.manager_collaborator_id;

  return jsonb_build_object(
    'id', v_account.id,
    'role', v_account.role,
    'email', v_account.email,
    'full_name', coalesce(v_name, 'Colaborador'),
    'job_title', coalesce(v_title, ''),
    'unit_id', v_account.unit_id,
    'unit_name', coalesce(v_unit, ''),
    'collaborator_id', v_account.collaborator_id,
    'manager_name', v_manager,
    'must_change_password', v_account.must_change_password
  );
end;
$$;

drop function if exists public.people_list_house_accounts(text);

create or replace function public.people_list_house_accounts(p_token text)
returns table (
  id uuid,
  collaborator_id uuid,
  full_name text,
  unit_id uuid,
  unit_name text,
  role text,
  email text,
  active boolean,
  created_at timestamptz,
  manager_name text,
  must_change_password boolean
)
language plpgsql
security definer
set search_path = public, private, extensions
as $$
begin
  perform private.require_people_staff(p_token);
  return query
  select
    a.id,
    a.collaborator_id,
    c.full_name,
    a.unit_id,
    u.name,
    a.role,
    a.email,
    a.active,
    a.created_at,
    g.full_name,
    a.must_change_password
  from public.house_accounts a
  join public.collaborators c on c.id = a.collaborator_id
  join public.units u on u.id = a.unit_id
  left join public.collaborators g on g.id = a.manager_collaborator_id
  order by a.active desc, c.full_name;
end;
$$;

create or replace function public.people_create_house_account(
  p_token text,
  p_collaborator_id uuid,
  p_role text,
  p_email text,
  p_password text
)
returns uuid
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_role text := lower(btrim(coalesce(p_role, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_person public.collaborators%rowtype;
  v_id uuid;
  v_manager uuid;
begin
  perform private.require_people_staff(p_token);

  if v_role not in ('gerente', 'colaborador') then
    raise exception 'O acesso só pode ser de gerente ou de colaborador.';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;
  if v_email in ('admin@panelavelha.com') or exists (
    select 1 from public.staff_access s where lower(s.email) = v_email
  ) then
    raise exception 'Este e-mail já é usado pela administração ou pelo RH.';
  end if;
  if char_length(coalesce(p_password, '')) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;

  select * into v_person from public.collaborators where id = p_collaborator_id;
  if not found then
    raise exception 'Colaborador não encontrado.';
  end if;
  if v_person.status is distinct from 'ativo' then
    raise exception 'Só pessoas ativas recebem acesso ao painel.';
  end if;
  if exists (select 1 from public.house_accounts a where a.collaborator_id = p_collaborator_id) then
    raise exception 'Esta pessoa já tem acesso ao painel.';
  end if;
  if exists (select 1 from public.house_accounts a where a.email = v_email) then
    raise exception 'Este e-mail já está em uso.';
  end if;

  select c.id into v_manager
  from public.collaborators c
  where c.unit_id = v_person.unit_id
    and c.status = 'ativo'
    and c.job_title ~* '^gerente$'
  order by c.hired_on nulls last, c.created_at
  limit 1;

  if v_role = 'gerente' then
    v_manager := v_person.id;
  end if;

  insert into public.house_accounts (
    collaborator_id, unit_id, role, email, password_hash, manager_collaborator_id, must_change_password
  ) values (
    v_person.id,
    v_person.unit_id,
    v_role,
    v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    v_manager,
    true
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.house_change_password(text, text, text) from public;
grant execute on function public.house_change_password(text, text, text) to anon, authenticated;
grant execute on function public.house_me(text) to anon, authenticated;
grant execute on function public.people_list_house_accounts(text) to anon, authenticated;
grant execute on function public.people_create_house_account(text, uuid, text, text, text) to anon, authenticated;
