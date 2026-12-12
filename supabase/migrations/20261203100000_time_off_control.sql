-- Controle de folgas mensais e compensações de feriados.
create table if not exists public.collaborator_time_off (
  id uuid primary key default gen_random_uuid(),
  collaborator_id uuid not null references public.collaborators (id) on delete cascade,
  unit_id uuid not null references public.units (id),
  entry_type text not null check (entry_type in ('folga_mensal', 'compensacao_feriado')),
  off_date date not null,
  is_purchased boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists collaborator_time_off_date_idx on public.collaborator_time_off (off_date desc);
create index if not exists collaborator_time_off_collaborator_idx on public.collaborator_time_off (collaborator_id, off_date desc);

alter table public.collaborator_time_off enable row level security;
revoke all on table public.collaborator_time_off from public, anon, authenticated;

create or replace function public.rh_list_time_off(p_token text)
returns table (
  id uuid, collaborator_id uuid, collaborator_name text, unit_id uuid, unit_name text,
  entry_type text, off_date date, is_purchased boolean, notes text, created_at timestamptz
)
language plpgsql security definer set search_path = public, private
as $$
begin
  if not private.valid_rh_session(p_token) then raise exception 'Sessão do RH expirada. Entre novamente.'; end if;
  return query
  select t.id, t.collaborator_id, c.full_name, t.unit_id, u.name, t.entry_type, t.off_date, t.is_purchased, t.notes, t.created_at
  from public.collaborator_time_off t
  join public.collaborators c on c.id = t.collaborator_id
  join public.units u on u.id = t.unit_id
  order by t.off_date desc, c.full_name;
end;
$$;

create or replace function public.rh_create_time_off(
  p_token text, p_collaborator_id uuid, p_entry_type text, p_off_date date,
  p_is_purchased boolean default false, p_notes text default ''
) returns uuid
language plpgsql security definer set search_path = public, private
as $$
declare v_id uuid; v_unit_id uuid;
begin
  if not private.valid_rh_session(p_token) then raise exception 'Sessão do RH expirada. Entre novamente.'; end if;
  select unit_id into v_unit_id from public.collaborators where id = p_collaborator_id and status = 'ativo';
  if v_unit_id is null then raise exception 'Selecione um colaborador ativo.'; end if;
  if p_entry_type not in ('folga_mensal', 'compensacao_feriado') or p_off_date is null then
    raise exception 'Informe o tipo e a data da folga.';
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'A observação pode ter até 500 caracteres.'; end if;
  insert into public.collaborator_time_off (collaborator_id, unit_id, entry_type, off_date, is_purchased, notes)
  values (p_collaborator_id, v_unit_id, p_entry_type, p_off_date, coalesce(p_is_purchased, false), left(btrim(coalesce(p_notes, '')), 500))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.rh_delete_time_off(p_token text, p_time_off_id uuid)
returns void
language plpgsql security definer set search_path = public, private
as $$
begin
  if not private.valid_rh_session(p_token) then raise exception 'Sessão do RH expirada. Entre novamente.'; end if;
  delete from public.collaborator_time_off where id = p_time_off_id;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
end;
$$;

create or replace function public.rh_bulk_create_time_off(p_token text, p_entries jsonb)
returns integer
language plpgsql security definer set search_path = public, private
as $$
declare v_entry jsonb; v_collaborator_id uuid; v_unit_id uuid; v_count integer := 0;
begin
  if not private.valid_rh_session(p_token) then raise exception 'Sessão do RH expirada. Entre novamente.'; end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) = 0 then raise exception 'Não há lançamentos para importar.'; end if;
  for v_entry in select value from jsonb_array_elements(p_entries)
  loop
    v_collaborator_id := nullif(v_entry->>'collaborator_id', '')::uuid;
    select unit_id into v_unit_id from public.collaborators where id = v_collaborator_id and status = 'ativo';
    if v_unit_id is null then raise exception 'Um dos colaboradores da planilha não está ativo.'; end if;
    if v_entry->>'entry_type' not in ('folga_mensal', 'compensacao_feriado') or nullif(v_entry->>'off_date', '') is null then
      raise exception 'Um lançamento da planilha tem tipo ou data inválidos.';
    end if;
    if char_length(coalesce(v_entry->>'notes', '')) > 500 then raise exception 'Uma observação da planilha excede 500 caracteres.'; end if;
    insert into public.collaborator_time_off (collaborator_id, unit_id, entry_type, off_date, is_purchased, notes)
    values (v_collaborator_id, v_unit_id, v_entry->>'entry_type', (v_entry->>'off_date')::date,
      coalesce((v_entry->>'is_purchased')::boolean, false), left(btrim(coalesce(v_entry->>'notes', '')), 500));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.rh_list_time_off(text) from public;
revoke all on function public.rh_create_time_off(text, uuid, text, date, boolean, text) from public;
revoke all on function public.rh_delete_time_off(text, uuid) from public;
revoke all on function public.rh_bulk_create_time_off(text, jsonb) from public;
grant execute on function public.rh_list_time_off(text) to anon, authenticated;
grant execute on function public.rh_create_time_off(text, uuid, text, date, boolean, text) to anon, authenticated;
grant execute on function public.rh_delete_time_off(text, uuid) to anon, authenticated;
grant execute on function public.rh_bulk_create_time_off(text, jsonb) to anon, authenticated;
