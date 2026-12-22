-- Acessos da casa: gerente e colaborador entram no painel com sessão própria.
-- Tabelas trancadas por RLS (sem policy de cliente). Tudo passa por RPC.

create table if not exists public.house_accounts (
  id uuid primary key default gen_random_uuid(),
  collaborator_id uuid not null unique references public.collaborators (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete restrict,
  role text not null,
  email text not null,
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint house_accounts_role_chk check (role in ('gerente', 'colaborador')),
  constraint house_accounts_email_chk check (
    email = lower(email)
    and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  )
);

create unique index if not exists house_accounts_email_key on public.house_accounts (email);
create index if not exists house_accounts_unit_role_idx on public.house_accounts (unit_id, role, active);

comment on table public.house_accounts is
  'Login de gerente e colaborador. Senha só em hash. Não é exposta ao cliente.';

alter table public.house_accounts enable row level security;
alter table public.house_accounts force row level security;
revoke all on table public.house_accounts from public, anon, authenticated;

create table if not exists private.house_sessions (
  token_hash text primary key,
  account_id uuid not null references public.house_accounts (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists house_sessions_account_idx on private.house_sessions (account_id);
create index if not exists house_sessions_expires_idx on private.house_sessions (expires_at);

alter table private.house_sessions enable row level security;
revoke all on table private.house_sessions from public, anon, authenticated;

create or replace function private.require_people_staff(p_token text)
returns text
language plpgsql
security definer
set search_path = public, private, extensions
as $$
begin
  if private.valid_admin_session(p_token) then
    return 'admin';
  end if;
  if private.valid_rh_session(p_token) then
    return 'rh';
  end if;
  raise exception 'Sessão expirada. Entre novamente.';
end;
$$;

create or replace function private.require_house_account(p_token text)
returns public.house_accounts
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_hash text;
  v_id uuid;
  v_account public.house_accounts%rowtype;
begin
  if coalesce(length(p_token), 0) <> 64 then
    raise exception 'Sessão expirada. Entre novamente.';
  end if;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  update private.house_sessions
     set last_seen_at = now()
   where token_hash = v_hash and expires_at > now()
  returning account_id into v_id;
  if v_id is null then
    raise exception 'Sessão expirada. Entre novamente.';
  end if;
  select * into v_account
  from public.house_accounts
  where id = v_id and active;
  if not found then
    raise exception 'Sessão expirada. Entre novamente.';
  end if;
  return v_account;
end;
$$;

revoke all on function private.require_people_staff(text) from public, anon, authenticated;
revoke all on function private.require_house_account(text) from public, anon, authenticated;

create or replace function public.house_start_session(p_email text, p_password text)
returns text
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_account public.house_accounts%rowtype;
  v_token text;
begin
  select * into v_account
  from public.house_accounts
  where email = lower(btrim(coalesce(p_email, '')))
    and active
    and password_hash = extensions.crypt(coalesce(p_password, ''), password_hash);

  if not found then
    raise exception 'E-mail ou senha inválidos.';
  end if;

  delete from private.house_sessions where expires_at <= now() or account_id = v_account.id;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.house_sessions (token_hash, account_id, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_account.id, now() + interval '8 hours');
  return v_token;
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
begin
  v_account := private.require_house_account(p_token);
  select c.full_name, c.job_title, u.name
    into v_name, v_title, v_unit
  from public.collaborators c
  join public.units u on u.id = c.unit_id
  where c.id = v_account.collaborator_id;

  return jsonb_build_object(
    'id', v_account.id,
    'role', v_account.role,
    'email', v_account.email,
    'full_name', coalesce(v_name, 'Colaborador'),
    'job_title', coalesce(v_title, ''),
    'unit_id', v_account.unit_id,
    'unit_name', coalesce(v_unit, ''),
    'collaborator_id', v_account.collaborator_id
  );
end;
$$;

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
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, private, extensions
as $$
begin
  perform private.require_people_staff(p_token);
  return query
  select a.id, a.collaborator_id, c.full_name, a.unit_id, u.name, a.role, a.email, a.active, a.created_at
  from public.house_accounts a
  join public.collaborators c on c.id = a.collaborator_id
  join public.units u on u.id = a.unit_id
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

  insert into public.house_accounts (collaborator_id, unit_id, role, email, password_hash)
  values (
    v_person.id,
    v_person.unit_id,
    v_role,
    v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf'))
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.people_reset_house_password(p_token text, p_account_id uuid, p_password text)
returns void
language plpgsql
security definer
set search_path = public, private, extensions
as $$
begin
  perform private.require_people_staff(p_token);
  if char_length(coalesce(p_password, '')) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;
  update public.house_accounts
     set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_account_id;
  if not found then
    raise exception 'Acesso não encontrado.';
  end if;
  delete from private.house_sessions where account_id = p_account_id;
end;
$$;

create or replace function public.people_revoke_house_account(p_token text, p_account_id uuid)
returns void
language plpgsql
security definer
set search_path = public, private, extensions
as $$
begin
  perform private.require_people_staff(p_token);
  update public.house_accounts
     set active = false, updated_at = now()
   where id = p_account_id;
  if not found then
    raise exception 'Acesso não encontrado.';
  end if;
  delete from private.house_sessions where account_id = p_account_id;
end;
$$;

create or replace function public.house_unit_people(p_token text)
returns table (
  id uuid,
  unit_id uuid,
  unit_name text,
  full_name text,
  job_title text,
  status text,
  hired_on date
)
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_account public.house_accounts;
begin
  v_account := private.require_house_account(p_token);
  if v_account.role = 'colaborador' then
    return query
    select c.id, c.unit_id, u.name, c.full_name, c.job_title, c.status, c.hired_on
    from public.collaborators c
    join public.units u on u.id = c.unit_id
    where c.id = v_account.collaborator_id;
    return;
  end if;
  if v_account.role <> 'gerente' then
    raise exception 'Sem permissão para ver a equipe.';
  end if;
  return query
  select c.id, c.unit_id, u.name, c.full_name, c.job_title, c.status, c.hired_on
  from public.collaborators c
  join public.units u on u.id = c.unit_id
  where c.unit_id = v_account.unit_id
  order by c.status = 'ativo' desc, c.full_name;
end;
$$;

create or replace function public.house_my_desk(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_account public.house_accounts;
  v_name text;
  v_title text;
  v_unit text;
begin
  v_account := private.require_house_account(p_token);
  select c.full_name, c.job_title, u.name
    into v_name, v_title, v_unit
  from public.collaborators c
  join public.units u on u.id = c.unit_id
  where c.id = v_account.collaborator_id;

  return jsonb_build_object(
    'full_name', coalesce(v_name, 'Colaborador'),
    'job_title', coalesce(v_title, ''),
    'unit_name', coalesce(v_unit, ''),
    'role', v_account.role,
    'documentos_pendentes', (
      select count(*) from public.personnel_documents d
      where d.collaborator_id = v_account.collaborator_id and d.status = 'pendente'
    ),
    'documentos_disponiveis', (
      select count(*) from public.personnel_documents d
      where d.collaborator_id = v_account.collaborator_id and d.status = 'disponivel'
    ),
    'documentos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'kind', d.kind,
        'status', d.status,
        'file_name', d.file_name,
        'issued_on', d.issued_on
      ) order by d.created_at desc)
      from public.personnel_documents d
      where d.collaborator_id = v_account.collaborator_id
        and d.status in ('pendente', 'disponivel')
    ), '[]'::jsonb),
    'horas_lancadas_mes', (
      select count(*) from public.time_entries t
      where t.collaborator_id = v_account.collaborator_id
        and t.work_date >= date_trunc('month', current_date)::date
    )
  );
end;
$$;

revoke all on function public.house_start_session(text, text) from public;
revoke all on function public.house_me(text) from public;
revoke all on function public.people_list_house_accounts(text) from public;
revoke all on function public.people_create_house_account(text, uuid, text, text, text) from public;
revoke all on function public.people_reset_house_password(text, uuid, text) from public;
revoke all on function public.people_revoke_house_account(text, uuid) from public;
revoke all on function public.house_unit_people(text) from public;
revoke all on function public.house_my_desk(text) from public;

grant execute on function public.house_start_session(text, text) to anon, authenticated;
grant execute on function public.house_me(text) to anon, authenticated;
grant execute on function public.people_list_house_accounts(text) to anon, authenticated;
grant execute on function public.people_create_house_account(text, uuid, text, text, text) to anon, authenticated;
grant execute on function public.people_reset_house_password(text, uuid, text) to anon, authenticated;
grant execute on function public.people_revoke_house_account(text, uuid) to anon, authenticated;
grant execute on function public.house_unit_people(text) to anon, authenticated;
grant execute on function public.house_my_desk(text) to anon, authenticated;
